import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { listLedgerBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { hideBudgetPrompt, isBudgetPromptHidden } from '../../data/deviceSettings.ts';
import { firstExpenseDate, listExpensesBetween } from '../../data/expenses.ts';
import { getLedgerView } from '../../data/ledgers.ts';
import { listRecurring } from '../../data/recurring.ts';
import {
  ledgerBudget,
  nextPeriodKey,
  periodKey,
  previousPeriodKey,
  progress,
  spentByCategory,
  type PeriodKey,
} from '../../domain/budget.ts';
import { formatDay, formatMonth, monthOf, type IsoDate } from '../../domain/dates.ts';
import { describeExpense, groupByDay } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { periodOfKey } from '../../domain/period.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ExpenseList } from '../../ui/ExpenseList.tsx';
import { BudgetCard, NoBudgetCard } from './BudgetCard.tsx';
import { CategoryTiles } from './CategoryTiles.tsx';
import styles from './HomeScreen.module.css';

export interface HomeScreenProps {
  ledgerId: Id;
  today: IsoDate;
  /** Opens the ledger switcher. */
  onSwitchLedger: () => void;
  /** Opens the Set budget sheet for this ledger. */
  onSetBudget: () => void;
  /** Opens an expense for editing; `ledgerId` is the ledger it's in. */
  onEditExpense: (expense: Expense, ledgerId: Id) => void;
  /** Deletes an expense (swiped away). */
  onDeleteExpense: (expense: Expense) => void;
  /** The month (or year) picked with the arrows, and the ledger it was picked on; kept by the app so it survives leaving home. */
  picked: PickedPeriod | null;
  onPick: (picked: PickedPeriod) => void;
  /** Opens a category's detail for the period shown. */
  onOpenCategory: (ledgerCategoryId: Id, period: PeriodKey) => void;
}

/** A period chosen with home's arrows, for one ledger. */
export interface PickedPeriod {
  ledgerId: Id;
  key: PeriodKey;
}

/**
 * One ledger's current period (this month for Everyday, this year for the
 * yearly ledgers): what's left of the budget, and every expense, by day.
 */
export function HomeScreen({
  ledgerId,
  today,
  onSwitchLedger,
  onSetBudget,
  onEditExpense,
  onDeleteExpense,
  picked,
  onPick,
  onOpenCategory,
}: HomeScreenProps) {
  const db = getDatabase();
  // Switching ledger goes back to the current month (or year).
  const pickedKey = picked?.ledgerId === ledgerId ? picked.key : null;

  // Everything home shows comes from one query, so switching ledger or month
  // swaps it all at once: what's on screen stays until the new data is ready,
  // instead of mixing the two for a moment.
  const data = useLiveQuery(async () => {
    const view = await getLedgerView(db, ledgerId);
    if (!view) return undefined;
    const ledgerPeriod = view.ledger.period;
    const currentKey = periodKey(ledgerPeriod, today);
    const key = pickedKey ?? currentKey;
    const period = periodOfKey(ledgerPeriod, key);
    const [expenses, budgets, recurring, firstDate] = await Promise.all([
      listExpensesBetween(db, ledgerId, period.first, period.last),
      listLedgerBudgets(db, ledgerId),
      listRecurring(db),
      firstExpenseDate(db, ledgerId),
    ]);
    // The arrows go back as far as the first expense or budget.
    const starts = [currentKey, ...budgets.map((b) => b.startsFrom)];
    if (firstDate) starts.push(periodKey(ledgerPeriod, firstDate));
    const earliestKey = starts.reduce((min, k) => (k < min ? k : min));
    return { ledgerId, key, currentKey, earliestKey, view, period, expenses, budgets, recurring };
  }, [db, ledgerId, today, pickedKey]);

  const [promptHidden, setPromptHidden] = useState(() => new Set<Id>());
  if (!data) return null;

  const { view, period, expenses, budgets, recurring, key, currentKey, earliestKey } = data;
  const shownLedgerId = data.ledgerId;
  const ledgerPeriod = view.ledger.period;
  const isCurrent = key === currentKey;
  const unit = ledgerPeriod === 'month' ? 'month' : 'year';
  const recurringById = new Map(recurring.map((r) => [r.id, r]));
  const byLedgerCategory = new Map(view.categories.map((c) => [c.ledgerCategory.id, c]));

  // "Spent in November" for a month, "Spent in 2026" for a year.
  const spentIn = period.label.split(' ')[0];
  const total = sumPence(expenses.map((e) => e.amount));
  const count = expenses.length;
  const { total: budget, byCategory } = ledgerBudget(
    budgets,
    view.categories.map((c) => c.ledgerCategory.id),
    key,
  );
  const nextKey = nextPeriodKey(ledgerPeriod, key);
  const nextLabel = ledgerPeriod === 'month' ? formatMonth(nextKey).split(' ')[0]! : nextKey;
  const thisMonth = monthOf(today);
  const spentThisMonth = sumPence(expenses.filter((e) => monthOf(e.date) === thisMonth).map((e) => e.amount));
  const showPrompt =
    isCurrent && budget === 0 && !promptHidden.has(shownLedgerId) && !isBudgetPromptHidden(shownLedgerId);
  const go = (to: PeriodKey) => {
    onPick({ ledgerId: shownLedgerId, key: to });
    window.scrollTo({ top: 0 });
  };

  return (
    // A new key when the ledger or period changes replays a short fade-in.
    <main key={`${shownLedgerId}/${key}`} className={styles.home}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <h1 className={styles.title}>
            <HapticButton
              wrapClassName={styles.switchWrap}
              className={styles.switch}
              aria-haspopup="dialog"
              aria-description="Change ledger"
              onClick={onSwitchLedger}
            >
              {view.ledger.name}
              <span className={styles.switchIcon}>
                <Icon name="chevron-down" size={16} strokeWidth={2.5} />
              </span>
            </HapticButton>
          </h1>
          <p className={styles.month}>{period.label}</p>
        </div>
        <div className={styles.arrows}>
          <HapticButton
            className={styles.arrow}
            aria-label={`Previous ${unit}`}
            disabled={key <= earliestKey}
            onClick={() => go(previousPeriodKey(ledgerPeriod, key))}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-left" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
          <HapticButton
            className={styles.arrow}
            aria-label={`Next ${unit}`}
            disabled={isCurrent}
            onClick={() => go(nextKey)}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-right" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
        </div>
      </header>

      {budget > 0 && (
        <BudgetCard
          progress={progress(ledgerPeriod, key, budget, total, today)}
          unit={unit}
          periodName={period.label}
          nextLabel={nextLabel}
          spentThisMonth={ledgerPeriod === 'year' && isCurrent ? spentThisMonth : null}
          onSetBudget={isCurrent ? onSetBudget : null}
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
        <section className={styles.hero} aria-label={`Spent in ${period.label}`}>
          <p className={styles.heroLabel}>Spent in {spentIn}</p>
          <p className={styles.heroAmount}>{formatPence(total)}</p>
          <p className={styles.heroNote}>{count === 1 ? '1 expense' : `${count} expenses`}</p>
        </section>
      )}

      <CategoryTiles
        categories={view.categories}
        budgets={byCategory}
        spent={spentByCategory(expenses)}
        onOpen={(ledgerCategoryId) => onOpenCategory(ledgerCategoryId, key)}
      />

      {expenses.length === 0 && (
        <section className={styles.empty}>
          <p className={styles.emptyTitle}>
            {isCurrent ? `No expenses yet ${period.relative}` : `No expenses in ${period.label}`}
          </p>
          {isCurrent && <p className={styles.emptyHint}>Tap + to add your first one.</p>}
        </section>
      )}

      <ExpenseList
        sections={groupByDay(expenses).map((day) => ({
          key: day.date,
          title: formatDay(day.date, today),
          total: formatPence(sumPence(day.items.map((e) => e.amount))),
          rows: day.items.map((expense) => {
            const category = byLedgerCategory.get(expense.ledgerCategoryId);
            const recurringEvery =
              expense.recurringId === null ? null : (recurringById.get(expense.recurringId)?.every ?? 'month');
            return {
              id: expense.id,
              ...describeExpense(expense, {
                category: category?.category.name ?? 'Unknown category',
                subcategory: category?.subcategories.find((sub) => sub.id === expense.subcategoryId)?.name ?? null,
                repeats: recurringEvery,
              }),
              amount: formatPence(expense.amount),
              icon: category?.category.icon ?? 'circle',
              colour: category?.category.colour ?? 'slate',
              repeats: expense.recurringId !== null,
            };
          }),
        }))}
        onOpen={(id) => {
          const expense = expenses.find((e) => e.id === id);
          if (expense) onEditExpense(expense, shownLedgerId);
        }}
        onDelete={(id) => {
          const expense = expenses.find((e) => e.id === id);
          if (expense) onDeleteExpense(expense);
        }}
      />
    </main>
  );
}
