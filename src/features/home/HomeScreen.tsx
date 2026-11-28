import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { listMonthExpenses } from '../../data/expenses.ts';
import { getLedgerView, type LedgerCategoryView } from '../../data/ledgers.ts';
import { formatDay, formatMonth, monthOf, type IsoDate } from '../../domain/dates.ts';
import { groupByDay } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import styles from './HomeScreen.module.css';

export interface HomeScreenProps {
  ledgerId: Id;
  today: IsoDate;
}

/** This month in one ledger: the total spent and every expense, by day. */
export function HomeScreen({ ledgerId, today }: HomeScreenProps) {
  const db = getDatabase();
  const month = monthOf(today);
  const view = useLiveQuery(() => getLedgerView(db, ledgerId), [db, ledgerId]);
  const expenses = useLiveQuery(() => listMonthExpenses(db, ledgerId, month), [db, ledgerId, month]);

  const byLedgerCategory = new Map(view?.categories.map((c) => [c.ledgerCategory.id, c]));
  const monthName = formatMonth(month).split(' ')[0];
  const total = sumPence((expenses ?? []).map((e) => e.amount));
  const count = expenses?.length ?? 0;

  return (
    <main className={styles.home}>
      <header className={styles.header}>
        <h1 className={styles.title}>{view?.ledger.name ?? 'Tally'}</h1>
        <p className={styles.month}>{formatMonth(month)}</p>
      </header>

      <section className={styles.hero} aria-label="This month">
        <p className={styles.heroLabel}>Spent in {monthName}</p>
        <p className={styles.heroAmount}>{formatPence(total)}</p>
        <p className={styles.heroNote}>{count === 1 ? '1 expense' : `${count} expenses`}</p>
      </section>

      {expenses && expenses.length === 0 && (
        <section className={styles.empty}>
          <p className={styles.emptyTitle}>No expenses yet this month</p>
          <p className={styles.emptyHint}>Tap + to add your first one.</p>
        </section>
      )}

      {groupByDay(expenses ?? []).map((day) => (
        <section key={day.date} className={styles.day} aria-labelledby={`day-${day.date}`}>
          <h2 id={`day-${day.date}`} className={styles.dayHeader}>
            <span>{formatDay(day.date, today)}</span>
            <span>{formatPence(sumPence(day.items.map((e) => e.amount)))}</span>
          </h2>
          <ul className={styles.list}>
            {day.items.map((expense) => (
              <ExpenseRow key={expense.id} expense={expense} category={byLedgerCategory.get(expense.ledgerCategoryId)} />
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

function ExpenseRow({ expense, category }: { expense: Expense; category: LedgerCategoryView | undefined }) {
  const sub = category?.subcategories.find((s) => s.id === expense.subcategoryId);
  const categoryName = category?.category.name ?? 'Unknown category';
  const title = expense.note ?? sub?.name ?? categoryName;
  const detail = expense.note === null ? (sub ? categoryName : '') : [categoryName, sub?.name].filter(Boolean).join(' · ');

  return (
    <li className={styles.row}>
      <CategoryIcon icon={category?.category.icon ?? 'circle'} colour={category?.category.colour ?? 'slate'} />
      <div className={styles.rowText}>
        <p className={styles.rowTitle}>{title}</p>
        {detail && <p className={styles.rowDetail}>{detail}</p>}
      </div>
      <span className={styles.rowAmount}>{formatPence(expense.amount)}</span>
    </li>
  );
}
