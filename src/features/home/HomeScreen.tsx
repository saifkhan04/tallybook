import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { listLedgerBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { hideBudgetPrompt, isBudgetPromptHidden } from '../../data/deviceSettings.ts';
import { listExpensesBetween } from '../../data/expenses.ts';
import { getLedgerView, type LedgerCategoryView } from '../../data/ledgers.ts';
import { listRecurring } from '../../data/recurring.ts';
import { ledgerBudget, nextPeriodKey, periodKey, progress } from '../../domain/budget.ts';
import { formatDay, formatMonth, monthOf, type IsoDate } from '../../domain/dates.ts';
import { groupByDay } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { periodContaining } from '../../domain/period.ts';
import type { Recurring } from '../../domain/recurring.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { BudgetCard, NoBudgetCard } from './BudgetCard.tsx';
import styles from './HomeScreen.module.css';

export interface HomeScreenProps {
  ledgerId: Id;
  today: IsoDate;
  /** Opens the ledger switcher. */
  onSwitchLedger: () => void;
  /** Opens the Set budget sheet for this ledger. */
  onSetBudget: () => void;
}

/**
 * One ledger's current period (this month for Everyday, this year for the
 * yearly ledgers): what's left of the budget, and every expense, by day.
 */
export function HomeScreen({ ledgerId, today, onSwitchLedger, onSetBudget }: HomeScreenProps) {
  const db = getDatabase();
  // Everything home shows comes from one query, so switching ledger swaps it
  // all at once: the old ledger stays on screen until the new one is ready,
  // instead of mixing the two for a moment.
  const data = useLiveQuery(async () => {
    const view = await getLedgerView(db, ledgerId);
    if (!view) return undefined;
    const period = periodContaining(view.ledger.period, today);
    const [expenses, budgets, recurring] = await Promise.all([
      listExpensesBetween(db, ledgerId, period.first, period.last),
      listLedgerBudgets(db, ledgerId),
      listRecurring(db),
    ]);
    return { ledgerId, view, period, expenses, budgets, recurring };
  }, [db, ledgerId, today]);
  const view = data?.view;
  const period = data?.period;
  const expenses = data?.expenses;
  const budgets = data?.budgets;
  const recurring = data?.recurring;
  const shownLedgerId = data?.ledgerId ?? ledgerId;
  const [promptHidden, setPromptHidden] = useState(() => new Set<Id>());
  const recurringById = new Map(recurring?.map((r) => [r.id, r]));

  const byLedgerCategory = new Map(view?.categories.map((c) => [c.ledgerCategory.id, c]));
  // "Spent in November" for a month, "Spent in 2026" for a year.
  const spentIn = period ? period.label.split(' ')[0] : '';
  const total = sumPence((expenses ?? []).map((e) => e.amount));
  const count = expenses?.length ?? 0;

  const ledgerPeriod = view?.ledger.period ?? 'month';
  const key = periodKey(ledgerPeriod, today);
  const budget =
    view && budgets ? ledgerBudget(budgets, view.categories.map((c) => c.ledgerCategory.id), key).total : undefined;
  const nextKey = nextPeriodKey(ledgerPeriod, key);
  const nextLabel = ledgerPeriod === 'month' ? formatMonth(nextKey).split(' ')[0]! : nextKey;
  const thisMonth = monthOf(today);
  const spentThisMonth = sumPence((expenses ?? []).filter((e) => monthOf(e.date) === thisMonth).map((e) => e.amount));
  const showPrompt = budget === 0 && !promptHidden.has(shownLedgerId) && !isBudgetPromptHidden(shownLedgerId);

  return (
    // A new key when the ledger changes replays a short fade-in.
    <main key={shownLedgerId} className={styles.home}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          <HapticButton
            wrapClassName={styles.switchWrap}
            className={styles.switch}
            aria-haspopup="dialog"
            aria-description="Change ledger"
            onClick={onSwitchLedger}
          >
            {view?.ledger.name ?? 'Tally'}
            <span className={styles.switchIcon}>
              <Icon name="chevron-down" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
        </h1>
        <p className={styles.month}>{period?.label}</p>
      </header>

      {budget !== undefined && budget > 0 && expenses && (
        <BudgetCard
          progress={progress(ledgerPeriod, key, budget, total, today)}
          unit={ledgerPeriod}
          nextLabel={nextLabel}
          spentThisMonth={ledgerPeriod === 'year' ? spentThisMonth : null}
          onSetBudget={onSetBudget}
        />
      )}

      {showPrompt && (
        <NoBudgetCard
          onSetBudget={onSetBudget}
          onNotNow={() => {
            hideBudgetPrompt(shownLedgerId);
            setPromptHidden((hidden) => new Set(hidden).add(shownLedgerId));
          }}
        />
      )}

      {budget === 0 && (
        <section className={styles.hero} aria-label={period?.relative === 'this year' ? 'This year' : 'This month'}>
          <p className={styles.heroLabel}>Spent in {spentIn}</p>
          <p className={styles.heroAmount}>{formatPence(total)}</p>
          <p className={styles.heroNote}>{count === 1 ? '1 expense' : `${count} expenses`}</p>
        </section>
      )}

      {expenses && expenses.length === 0 && (
        <section className={styles.empty}>
          <p className={styles.emptyTitle}>No expenses yet {period?.relative}</p>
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
              <ExpenseRow
                key={expense.id}
                expense={expense}
                category={byLedgerCategory.get(expense.ledgerCategoryId)}
                recurring={expense.recurringId === null ? undefined : recurringById.get(expense.recurringId)}
              />
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

interface ExpenseRowProps {
  expense: Expense;
  category: LedgerCategoryView | undefined;
  recurring: Recurring | undefined;
}

function ExpenseRow({ expense, category, recurring }: ExpenseRowProps) {
  const sub = category?.subcategories.find((s) => s.id === expense.subcategoryId);
  const categoryName = category?.category.name ?? 'Unknown category';
  const title = expense.note ?? sub?.name ?? categoryName;
  const details: string[] = [];
  if (expense.note !== null) details.push(categoryName, ...(sub ? [sub.name] : []));
  else if (sub) details.push(categoryName);
  if (expense.recurringId !== null) details.push(recurring?.every === 'year' ? 'Repeats yearly' : 'Repeats monthly');
  const detail = details.join(' · ');

  return (
    <li className={styles.row}>
      <CategoryIcon
        icon={category?.category.icon ?? 'circle'}
        colour={category?.category.colour ?? 'slate'}
        repeats={expense.recurringId !== null}
      />
      <div className={styles.rowText}>
        <p className={styles.rowTitle}>{title}</p>
        {detail && <p className={styles.rowDetail}>{detail}</p>}
      </div>
      <span className={styles.rowAmount}>{formatPence(expense.amount)}</span>
    </li>
  );
}
