import type { CSSProperties } from 'react';
import type { Pace, Progress } from '../../domain/budget.ts';
import { formatPence, type Pence } from '../../domain/money.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './BudgetCard.module.css';

export interface BudgetCardProps {
  progress: Progress;
  unit: 'month' | 'year';
  periodName: string;
  /** Earlier periods are view-only. */
  onSetBudget: (() => void) | null;
}

const PACE_LABEL: Record<Pace, string> = { 'on-track': 'On track', 'above-pace': 'Above pace', over: 'Over budget' };
const PACE_CLASS: Record<Pace, string | undefined> = {
  'on-track': styles.onTrack,
  'above-pace': styles.abovePace,
  over: styles.overPill,
};

/** One ring shows spending; the tick marks an even pace through the period. */
export function BudgetCard({ progress, unit, periodName, onSetBudget }: BudgetCardProps) {
  const over = progress.left < 0;
  const past = progress.daysLeft === 0;
  const paceLabel = past && !over ? (progress.left === 0 ? 'On budget' : 'Under budget') : PACE_LABEL[progress.pace];
  const percentage = Math.round(progress.spentShare * 100);
  const ringStyle = {
    '--amount-length': Math.max(formatPence(Math.abs(progress.left)).length, 9),
    '--spent-angle': `${Math.min(progress.spentShare, 1) * 360}deg`,
    '--average-angle': `${progress.elapsedShare * 360}deg`,
  } as CSSProperties;

  return (
    <section className={`${styles.card} ${past ? styles.past : ''}`} aria-label={`Budget for ${periodName}`}>
      <div className={styles.main}>
        <div
          className={`${styles.ring} ${over ? styles.over : ''}`}
          style={ringStyle}
          role="img"
          aria-label={`${percentage}% of the budget spent; ${formatPence(Math.abs(progress.left))} ${over ? 'over budget' : 'left'}${past ? '' : `; average pace is ${Math.round(progress.elapsedShare * 100)}% of the ${unit} budget`}`}
        >
          {!past && <span className={styles.marker} aria-hidden="true"><span /></span>}
          <span className={styles.centre} aria-hidden="true">
            <strong>{formatPence(Math.abs(progress.left))}</strong>
            <span>{over ? 'over budget' : 'left'}</span>
            <small>{percentage}% spent</small>
          </span>
        </div>
        <div className={styles.details}>
          <div className={styles.metric}><span>Spent</span><strong>{formatPence(progress.spent)}</strong></div>
          <div className={styles.metric}><span>Budget</span><strong>{formatPence(progress.budget)}</strong></div>
          <div className={styles.badges}>
            {!past && <span className={`${styles.pill} ${styles.days}`}>{progress.daysLeft} {progress.daysLeft === 1 ? 'day' : 'days'} left</span>}
            <span className={`${styles.pill} ${PACE_CLASS[past && !over ? 'on-track' : progress.pace] ?? ''}`}>
              <Icon name={over || progress.pace === 'above-pace' && !past ? 'alert' : 'check'} size={13} strokeWidth={2.5} />
              {paceLabel}
            </span>
          </div>
        </div>
      </div>
      {(!past || onSetBudget) && (
        <div className={styles.footer}>
          {!past && <span className={styles.legend}><span aria-hidden="true" />Average today</span>}
          {onSetBudget && <HapticButton className={styles.set} onClick={onSetBudget} aria-label={`Set ${unit === 'month' ? 'monthly' : 'yearly'} budget`}>
            <Icon name="pencil" size={15} />Set budget
          </HapticButton>}
        </div>
      )}
    </section>
  );
}

export interface NoBudgetCardProps {
  spent: Pence;
  count: number;
  onSetBudget: () => void;
  onNotNow: () => void;
}

/** Shown on a ledger with no budget yet. */
export function NoBudgetCard({ spent, count, onSetBudget, onNotNow }: NoBudgetCardProps) {
  return (
    <section className={styles.empty} aria-labelledby="no-budget-title">
      <div className={styles.emptySummary}>
        <div>
          <h2 id="no-budget-title" className={styles.emptyTitle}>No budget yet</h2>
          <p className={styles.emptyText}>Set one to see what's left as you spend.</p>
        </div>
        <div className={styles.emptySpent}>
          <span>Spent</span>
          <strong>{formatPence(spent)}</strong>
          <small>{count === 1 ? '1 expense' : `${count} expenses`}</small>
        </div>
      </div>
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
