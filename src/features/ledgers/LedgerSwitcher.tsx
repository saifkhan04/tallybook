import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { spentThisPeriod } from '../../data/expenses.ts';
import { LedgerChangeError, setLedgerHidden } from '../../data/ledgerSettings.ts';
import { listLedgers } from '../../data/ledgers.ts';
import type { IsoDate } from '../../domain/dates.ts';
import type { Id, Ledger } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { periodContaining } from '../../domain/period.ts';
import { AutoHeight } from '../../ui/AutoHeight.tsx';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './LedgerSwitcher.module.css';

export const LEDGER_SWITCHER_TITLE_ID = 'ledger-switcher-title';

export interface LedgerSwitcherProps {
  currentLedgerId: Id;
  today: IsoDate;
  onChoose: (ledgerId: Id) => void;
  onClose: () => void;
  /** Opens the New ledger sheet in place of this one. */
  onNewLedger: () => void;
}

/** The chosen ledgers first, with the rest under More and ticks to edit visibility. */
export function LedgerSwitcher({ currentLedgerId, today, onChoose, onClose, onNewLedger }: LedgerSwitcherProps) {
  const db = getDatabase();
  const data = useLiveQuery(async () => {
    const ledgers = await listLedgers(db);
    return { ledgers, spent: await spentThisPeriod(db, ledgers, today) };
  }, [db, today]);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const writing = useRef(false);
  const shown = data?.ledgers.filter((l) => !l.hidden) ?? [];
  const hidden = data?.ledgers.filter((l) => l.hidden) ?? [];

  const toggle = async (ledger: Ledger) => {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    setProblem(null);
    try {
      await setLedgerHidden(db, ledger.id, !ledger.hidden, new Date());
    } catch (error) {
      setProblem(error instanceof LedgerChangeError && error.problem === 'last-visible-ledger'
        ? 'Keep at least one ledger in the switcher.'
        : 'Couldn’t save this change. Try again.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const row = (ledger: Ledger) => {
    const current = ledger.id === currentLedgerId;
    const type = ledger.period === 'month' ? 'Monthly' : 'Yearly';
    const total = data?.spent.get(ledger.id);
    const lastShown = !ledger.hidden && shown.length === 1;
    return (
      <li key={ledger.id}>
        <HapticButton
          wrapClassName={styles.rowWrap}
          className={styles.row}
          role={editing ? 'checkbox' : undefined}
          aria-checked={editing ? !ledger.hidden : undefined}
          aria-label={editing ? `${ledger.name}, ${type}` : undefined}
          aria-current={!editing && current ? 'true' : undefined}
          aria-describedby={editing && lastShown ? 'ledger-visibility-hint' : undefined}
          disabled={editing && (saving || lastShown)}
          onClick={() => editing ? void toggle(ledger) : onChoose(ledger.id)}
        >
          {editing && (
            <span aria-hidden="true" className={`${styles.tick} ${!ledger.hidden ? styles.tickOn : ''}`}>
              <Icon name="check" size={16} strokeWidth={3} />
            </span>
          )}
          <CategoryIcon icon={ledger.icon} colour={ledger.colour} />
          <span className={styles.text}>
            <span className={styles.name}>{ledger.name}</span>
            <span className={styles.period}>{type} · {periodContaining(ledger.period, today).label}</span>
          </span>
          {!editing && <span className={styles.spent}>{total === undefined ? '' : `${formatPence(total)} spent`}</span>}
          {!editing && (
            <span aria-hidden="true" className={`${styles.check} ${current ? styles.checkOn : ''}`}>
              <Icon name="check" size={20} strokeWidth={3} />
            </span>
          )}
        </HapticButton>
      </li>
    );
  };

  return (
    <div className={styles.switcher}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <h1 id={LEDGER_SWITCHER_TITLE_ID} className={styles.title}>Ledgers</h1>
        <div className={styles.actions}>
          <HapticButton className={styles.edit} disabled={!data || saving} onClick={() => editing ? onClose() : setEditing(true)}>
            {editing ? 'Done' : 'Edit'}
          </HapticButton>
          {!editing && (
            <HapticButton aria-label="Close" className={styles.close} onClick={onClose}>
              <span className={styles.closeCircle}>
                <Icon name="x" size={16} strokeWidth={2.5} />
              </span>
            </HapticButton>
          )}
        </div>
      </header>
      <AutoHeight>
        {editing ? (
          <>
            <p id="ledger-visibility-hint" className={styles.hint}>
              Tick the ledgers to keep in the switcher. The rest stay under More ledgers. Keep at least one ticked.
            </p>
            <ul className={styles.list}>{data?.ledgers.map(row)}</ul>
          </>
        ) : (
          <>
            <ul className={styles.list}>{shown.map(row)}</ul>
            {hidden.length > 0 && (
              <>
                <HapticButton wrapClassName={styles.rowWrap} className={styles.more}
                  aria-expanded={expanded} aria-controls="more-ledgers" onClick={() => setExpanded(!expanded)}>
                  <span className={styles.moreIcon}><Icon name="layers" size={22} /></span>
                  <span className={styles.text}>More ledgers</span>
                  <span className={styles.count}>{hidden.length}</span>
                  <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} />
                </HapticButton>
                {expanded && <ul id="more-ledgers" className={styles.list}>{hidden.map(row)}</ul>}
              </>
            )}
            <HapticButton wrapClassName={styles.rowWrap} className={styles.newLedger} onClick={onNewLedger}>
              <span className={styles.newIcon} aria-hidden="true"><Icon name="plus" size={20} strokeWidth={2.5} /></span>
              New ledger
            </HapticButton>
            <p className={`${styles.hint} ${styles.footerHint}`}>
              Tap Edit to choose which ledgers show here.
              {expanded && hidden.length > 0 && ' Ledgers under More work as usual.'}
            </p>
          </>
        )}
        {problem && <p role="alert" className={styles.problem}>{problem}</p>}
      </AutoHeight>
    </div>
  );
}
