import type { ReactNode } from 'react';
import type { Pace, Progress } from '../../domain/budget.ts';
import { formatPence, type Pence } from '../../domain/money.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './BudgetCard.module.css';

export interface BudgetCardProps {
  progress: Progress;
  /** "month" or "year". */
  unit: 'month' | 'year';
  /** "November 2026" or "2026", for screen readers. */
  periodName: string;
  /** The next period's name, for "December starts fresh". */
  nextLabel: string;
  /** Spent so far this calendar month, shown on yearly ledgers. */
  spentThisMonth: Pence | null;
  /** Opens the Set budget sheet; null for a past period, which is view-only. */
  onSetBudget: (() => void) | null;
}

const PACE_LABEL: Record<Pace, string> = { 'on-track': 'On track', 'above-pace': 'Spending fast', over: 'Over budget' };
const PACE_CLASS: Record<Pace, string | undefined> = {
  'on-track': styles.onTrack,
  'above-pace': styles.abovePace,
  over: styles.overPill,
};
const percent = (share: number) => `${Math.round(Math.min(share, 9.99) * 100)}%`;

/** "Left to spend" against the ledger's budget, with the pace for this month or year. */
export function BudgetCard({ progress, unit, periodName, nextLabel, spentThisMonth, onSetBudget }: BudgetCardProps) {
  const over = progress.pace === 'over';
  // A finished period is judged as a whole: under or over budget.
  const past = progress.daysLeft === 0;
  const paceLabel = past && !over ? 'Under budget' : PACE_LABEL[progress.pace];
  const days = progress.daysLeft === 1 ? '1 day' : `${progress.daysLeft} days`;

  let strip: ReactNode = null;
  if (past) {
    strip = null;
  } else if (over) {
    strip = (
      <>
        {progress.daysLeft > 0 && `${days} left. `}
        <strong>Anything else adds to the overspend.</strong> {nextLabel} starts fresh.
      </>
    );
  } else if (unit === 'year') {
    strip = spentThisMonth === null ? null : <>This month: <strong>{formatPence(spentThisMonth)} spent</strong></>;
  } else if (progress.perDay !== null && progress.daysLeft > 0) {
    strip =
      progress.daysLeft === 1 ? (
        <>You can spend <strong>{formatPence(progress.perDay)}</strong> today</>
      ) : (
        <>You can spend <strong>{formatPence(progress.perDay)} a day</strong> for the last {days}</>
      );
  }

  return (
    <section className={`${styles.card} ${over ? styles.over : ''}`} aria-label={`Budget for ${periodName}`}>
      <div className={styles.top}>
        <p className={styles.label}>{over ? 'Over budget by' : 'Left to spend'}</p>
        <span className={`${styles.pill} ${PACE_CLASS[past && !over ? 'on-track' : progress.pace] ?? ''}`}>
          <Icon name={progress.pace === 'on-track' || (past && !over) ? 'check' : 'alert'} size={13} strokeWidth={3} />
          {paceLabel}
        </span>
      </div>
      <p className={styles.amount}>{formatPence(Math.abs(progress.left))}</p>
      <div
        className={styles.bar}
        role="img"
        aria-label={`${percent(progress.spentShare)} of the budget spent, ${percent(progress.elapsedShare)} of the ${unit} gone`}
      >
        <div className={styles.track}>
          <div className={styles.fill} style={{ width: percent(Math.min(progress.spentShare, 1)) }} />
        </div>
        {progress.daysLeft > 0 && <div className={styles.marker} style={{ left: percent(progress.elapsedShare) }} />}
      </div>
      <div className={styles.row}>
        <span>
          {formatPence(progress.spent)} spent of {formatPence(progress.budget)}
        </span>
        {onSetBudget && (
          <HapticButton
            className={styles.set}
            onClick={onSetBudget}
            aria-label={`Set ${unit === 'month' ? 'monthly' : 'yearly'} budget`}
          >
            <Icon name="pencil" size={15} strokeWidth={2.25} />
            Set budget
          </HapticButton>
        )}
      </div>
      {strip && (
        <div className={styles.strip}>
          <Icon name="calendar" size={18} />
          <p>{strip}</p>
        </div>
      )}
    </section>
  );
}

export interface NoBudgetCardProps {
  onSetBudget: () => void;
  onNotNow: () => void;
}

/** Shown on a ledger with no budget yet. */
export function NoBudgetCard({ onSetBudget, onNotNow }: NoBudgetCardProps) {
  return (
    <section className={styles.empty} aria-labelledby="no-budget-title">
      <span className={styles.emptyIcon}>
        <Icon name="target" size={22} />
      </span>
      <h2 id="no-budget-title" className={styles.emptyTitle}>
        No budget yet
      </h2>
      <p className={styles.emptyText}>
        Set a budget to see how much is left as you spend. Or skip it and just track what you spend.
      </p>
      <div className={styles.emptyActions}>
        <HapticButton className={styles.primary} onClick={onSetBudget}>
          Set budget
        </HapticButton>
        <HapticButton className={styles.secondary} onClick={onNotNow}>
          Not now
        </HapticButton>
      </div>
    </section>
  );
}
