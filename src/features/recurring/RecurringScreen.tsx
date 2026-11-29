import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { listRecurringViews, type RecurringView } from '../../data/recurring.ts';
import { formatShortDay, type IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { describeDay, KIND_LABELS, nextDueDate, recurringStatus, recurringTotals } from '../../domain/recurring.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { AddRow } from '../../ui/AddRow.tsx';
import styles from './RecurringScreen.module.css';

export interface RecurringScreenProps {
  today: IsoDate;
  onBack: () => void;
  /** Opens the editor for a new bill or subscription. */
  onAdd: () => void;
  onOpen: (id: Id) => void;
}

type Filter = 'all' | 'bill' | 'subscription';
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'bill', label: 'Bills' },
  { value: 'subscription', label: 'Subscriptions' },
];

/** Every recurring payment: what goes out each month and year, then the payments by how often they repeat. */
export function RecurringScreen({ today, onBack, onAdd, onOpen }: RecurringScreenProps) {
  const db = getDatabase();
  const views = useLiveQuery(() => listRecurringViews(db), [db]);
  const [filter, setFilter] = useState<Filter>('all');
  if (!views) return null;

  const totals = recurringTotals(
    views.map((v) => v.recurring),
    today,
  );
  const paused = views.filter((v) => recurringStatus(v.recurring, today) === 'paused').map((v) => v.name);
  const shown = views.filter((v) => filter === 'all' || v.recurring.kind === filter);
  const sortByNext = (a: RecurringView, b: RecurringView) => {
    const order = (v: RecurringView) => (recurringStatus(v.recurring, today) === 'paused' ? '9' : (nextDueDate(v.recurring, today) ?? '9'));
    return order(a).localeCompare(order(b)) || a.name.localeCompare(b.name);
  };
  const ended = shown.filter((v) => recurringStatus(v.recurring, today) === 'ended');
  const running = shown.filter((v) => recurringStatus(v.recurring, today) !== 'ended');
  const monthly = running.filter((v) => v.recurring.every === 'month').sort(sortByNext);
  const everyFewMonths = running.filter((v) => v.recurring.every === '3-months' || v.recurring.every === '6-months').sort(sortByNext);
  const yearly = running.filter((v) => v.recurring.every === 'year').sort(sortByNext);
  const summaryDetail = [
    `Bills ${formatPence(totals.monthly.bills)}`,
    `Subscriptions ${formatPence(totals.monthly.subscriptions)}`,
    ...paused.map((name) => `${name} paused`),
  ].join(' · ');

  const group = (title: string, note: string, list: RecurringView[], muted = false) =>
    list.length > 0 && (
      <section className={styles.group} aria-label={title}>
        <div className={styles.groupHead}>
          <h2 className={styles.groupTitle}>{title}</h2>
          <span className={styles.groupNote}>{note}</span>
        </div>
        <ul className={`${styles.list} ${muted ? styles.muted : ''}`}>
          {list.map((view) => (
            <li key={view.recurring.id}>
              <Row view={view} today={today} onOpen={() => onOpen(view.recurring.id)} />
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <main className={styles.screen}>
      <div className={styles.topBar}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Settings
        </HapticButton>
      </div>
      <h1 className={styles.title}>Recurring payments</h1>

      <section className={styles.summary} aria-label="What goes out">
        <p className={styles.summaryLabel}>Goes out every month</p>
        <p className={styles.summaryAmount}>{formatPence(totals.monthly.total)}</p>
        <p className={styles.summaryDetail}>{summaryDetail}</p>
        {totals.yearly > 0 && (
          <p className={styles.summaryYearly}>
            <strong>+ {formatPence(totals.yearly)} a year</strong> <span>in payments that aren’t monthly</span>
          </p>
        )}
      </section>

      <AddRow label="Add recurring payment" onClick={onAdd} />

      {views.length === 0 ? (
        <p className={styles.empty}>
          No recurring payments yet. Add a bill or subscription above.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Show" className={styles.segmented}>
            {FILTERS.map((option) => (
              <HapticButton
                key={option.value}
                aria-pressed={filter === option.value}
                className={`${styles.segment} ${filter === option.value ? styles.segmentOn : ''}`}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </HapticButton>
            ))}
          </div>
          {group('Every month', 'by next date', monthly)}
          {group('Every 3 or 6 months', 'by next date', everyFewMonths)}
          {group('Every year', 'by next date', yearly)}
          {group('Ended', 'no more payments', ended, true)}
          {shown.length === 0 && <p className={styles.empty}>None of these yet.</p>}
        </>
      )}
    </main>
  );
}

function Row({ view, today, onOpen }: { view: RecurringView; today: IsoDate; onOpen: () => void }) {
  const { recurring, category } = view;
  const status = recurringStatus(recurring, today);
  const next = nextDueDate(recurring, today);
  const detail = [
    KIND_LABELS[recurring.kind],
    // A subscription is always in Subscriptions, so only a bill names its category.
    ...(recurring.kind === 'bill' ? [category.name] : []),
    ...(view.ledger.name !== 'Everyday' ? [view.ledger.name] : []),
    status === 'paused' ? 'Paused' : describeDay(recurring.every, recurring.startDate),
  ].join(' · ');
  let when: string;
  if (status === 'paused') when = 'Paused';
  else if (status === 'ended') when = recurring.endDate ? `Ended ${formatShortDay(recurring.endDate, today)}` : 'Ended';
  else when = `Next ${formatShortDay(next!, today)}`;

  return (
    <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpen}>
      <CategoryIcon icon={category.icon} colour={category.colour} />
      <span className={styles.rowText}>
        <span className={styles.rowName}>{view.name}</span>
        <span className={styles.rowDetail}>{detail}</span>
      </span>
      <span className={styles.rowEnd}>
        <span className={styles.rowAmount}>{formatPence(recurring.amount)}</span>
        <span className={`${styles.when} ${status === 'paused' ? styles.pausedChip : ''}`}>{when}</span>
      </span>
    </HapticButton>
  );
}
