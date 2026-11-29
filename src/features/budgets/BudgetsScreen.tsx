import { useLiveQuery } from 'dexie-react-hooks';
import type { CSSProperties } from 'react';
import { listBudgetSummaries, type LedgerBudgetSummary } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { formatMonth, type IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence, type Pence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './BudgetsScreen.module.css';

export interface BudgetsScreenProps {
  today: IsoDate;
  onBack: () => void;
  /** Opens a ledger's budget sheet. */
  onOpen: (ledgerId: Id) => void;
}

/** Whole pounds with no pence when there are none: "£1,850" or "£2.99". */
const shortPounds = (amount: Pence) => (amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatPence(amount));

/** Settings › Budgets: every ledger's total and category budgets in one place. */
export function BudgetsScreen({ today, onBack, onOpen }: BudgetsScreenProps) {
  const db = getDatabase();
  const summaries = useLiveQuery(() => listBudgetSummaries(db, today), [db, today]);

  return (
    <main className={styles.screen}>
      <div className={styles.topBar}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Settings
        </HapticButton>
      </div>
      <h1 className={styles.title}>Budgets</h1>
      <p className={styles.caption}>
        Each ledger has a total, and its categories can have their own. Tap a ledger to change them.
      </p>
      {summaries && (
        <ul className={styles.card} aria-label="Ledgers">
          {summaries.map((summary) => (
            <li key={summary.ledger.id}>
              <Row summary={summary} onOpen={() => onOpen(summary.ledger.id)} />
            </li>
          ))}
        </ul>
      )}
      <p className={styles.caption}>Past months and years keep the budgets they had.</p>
    </main>
  );
}

function Row({ summary, onOpen }: { summary: LedgerBudgetSummary; onOpen: () => void }) {
  const { ledger, total, spent, categoryCount, withBudget, nextChange } = summary;
  const unit = ledger.period === 'month' ? 'a month' : 'a year';
  const hasTotal = total.amount > 0;
  const percent = hasTotal ? Math.round((spent / total.amount) * 100) : 0;
  const over = hasTotal && spent > total.amount;
  const amount = hasTotal ? `${shortPounds(spent)} of ${shortPounds(total.amount)} ${unit}` : 'No total yet';
  const categories =
    withBudget === 0 ? 'No category budgets' : `${withBudget} of ${categoryCount} categories have a budget`;
  const when = (key: string) => (ledger.period === 'month' ? formatMonth(key).split(' ')[0]!.slice(0, 3) : key);
  const planned = nextChange
    ? `${nextChange.total.amount > 0 ? shortPounds(nextChange.total.amount) : 'No total'} from ${when(nextChange.startsFrom)}`
    : null;
  const detail = [total.auto && hasTotal ? 'Adds up its categories' : null, categories, planned].filter(Boolean).join(' · ');
  const ringStyle = { '--spent-angle': `${Math.min(percent, 100) * 3.6}deg` } as CSSProperties;

  return (
    <HapticButton
      wrapClassName={styles.rowWrap}
      className={styles.row}
      aria-label={`${ledger.name}: ${amount}${hasTotal ? `, ${percent}% spent` : ''}. ${detail}`}
      onClick={onOpen}
    >
      <CategoryIcon icon={ledger.icon} colour={ledger.colour} />
      <span className={styles.rowText}>
        <span className={styles.rowName}>{ledger.name}</span>
        <span className={`${styles.rowAmount} ${hasTotal ? '' : styles.none}`}>{amount}</span>
        <span className={styles.rowDetail}>{detail}</span>
      </span>
      {hasTotal && (
        <span className={`${styles.ring} ${over ? styles.over : ''}`} style={ringStyle} aria-hidden="true">
          <span>{percent}%</span>
        </span>
      )}
      <span className={styles.chevron}>
        <Icon name="chevron-right" size={16} strokeWidth={2.5} />
      </span>
    </HapticButton>
  );
}
