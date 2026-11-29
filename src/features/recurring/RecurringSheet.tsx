import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import {
  getRecurringView,
  pauseRecurring,
  removeRecurring,
  resumeRecurring,
  setRecurringEndDate,
  type RecurringView,
} from '../../data/recurring.ts';
import { formatShortDay, type IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { describeSchedule, nextDueDate, recurringStatus } from '../../domain/recurring.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './RecurringSheet.module.css';

export const RECURRING_SHEET_TITLE_ID = 'recurring-sheet-title';

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface RecurringSheetProps {
  recurringId: Id;
  today: IsoDate;
  onClose: () => void;
  /** Opens the editor for this payment, starting from its next payment. */
  onEdit: (view: RecurringView & { payments: number }, nextDate: IsoDate) => void;
  /** After End now, with the end date it had before, for Undo. */
  onEnded: (view: RecurringView, previousEndDate: IsoDate | null) => void;
  /** After Delete (past payments are kept), for Undo. */
  onRemoved: (view: RecurringView) => void;
}

/** One recurring payment: what it is and has paid, with Edit, Pause or Resume, End and Delete. */
export function RecurringSheet({ recurringId, today, onClose, onEdit, onEnded, onRemoved }: RecurringSheetProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getRecurringView(db, recurringId), [db, recurringId]);
  const [busy, setBusy] = useState(false);
  if (!view) return null;

  const { recurring, category, ledger } = view;
  const status = recurringStatus(recurring, today);
  const next = nextDueDate(recurring, today);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const facts: [string, string][] = [
    ['Amount', formatPence(recurring.amount)],
    ['Repeats', capitalise(describeSchedule(recurring.every, recurring.startDate))],
    [
      'Next payment',
      status === 'ended' ? 'None, it has ended' : status === 'paused' ? 'Paused' : formatShortDay(next!, today),
    ],
    ['Ends', recurring.endDate === null ? 'Never' : formatShortDay(recurring.endDate, today)],
    ['Paid so far', `${formatPence(view.paid)} · ${view.payments === 1 ? '1 payment' : `${view.payments} payments`}`],
  ];

  return (
    <div className={styles.sheet}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <CategoryIcon icon={category.icon} colour={category.colour} />
        <div className={styles.titles}>
          <h1 id={RECURRING_SHEET_TITLE_ID} className={styles.title}>
            {view.name}
          </h1>
          <p className={styles.subtitle}>
            {recurring.kind === 'bill' ? 'Bill' : 'Subscription'} · {category.name} · {ledger.name}
          </p>
        </div>
        <HapticButton aria-label="Close" className={styles.close} onClick={onClose}>
          <span className={styles.closeCircle}>
            <Icon name="x" size={16} strokeWidth={2.5} />
          </span>
        </HapticButton>
      </header>

      <dl className={styles.facts}>
        {facts.map(([term, value]) => (
          <div key={term} className={styles.fact}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div className={styles.actions}>
        {status === 'ended' ? (
          <ActionButton
            icon="repeat"
            label="Start again"
            disabled={busy}
            onClick={() => void run(() => setRecurringEndDate(db, recurring.id, null, new Date()))}
          />
        ) : (
          <>
            <ActionButton icon="pencil" label="Edit" disabled={busy} onClick={() => onEdit(view, next!)} />
            {status === 'paused' ? (
              <ActionButton
                icon="play"
                label="Resume"
                disabled={busy}
                onClick={() => void run(() => resumeRecurring(db, recurring.id, today, new Date()))}
              />
            ) : (
              <ActionButton
                icon="pause"
                label="Pause"
                disabled={busy}
                onClick={() => void run(() => pauseRecurring(db, recurring.id, new Date()))}
              />
            )}
            <ActionButton
              icon="stop"
              label="End now"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const previous = recurring.endDate;
                  await setRecurringEndDate(db, recurring.id, today, new Date());
                  onEnded(view, previous);
                })
              }
            />
          </>
        )}
        <ActionButton
          icon="trash"
          label="Delete"
          danger
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await removeRecurring(db, recurring.id, new Date());
              onRemoved(view);
              onClose();
            })
          }
        />
      </div>
      <p className={styles.note}>
        {status === 'paused'
          ? 'While paused, nothing is added. Resuming skips the payments missed meanwhile.'
          : 'Deleting stops future payments. Payments already made stay in your spending.'}
      </p>
    </div>
  );
}

interface ActionButtonProps {
  icon: string;
  label: string;
  onClick: () => void;
  disabled: boolean;
  danger?: boolean;
}

function ActionButton({ icon, label, onClick, disabled, danger = false }: ActionButtonProps) {
  return (
    <HapticButton
      wrapClassName={styles.actionWrap}
      className={`${styles.action} ${danger ? styles.danger : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={20} />
      {label}
    </HapticButton>
  );
}
