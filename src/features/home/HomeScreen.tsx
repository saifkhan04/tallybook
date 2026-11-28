import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { listLedgerBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { hideBudgetPrompt, isBudgetPromptHidden } from '../../data/deviceSettings.ts';
import { firstExpenseDate, listExpensesBetween } from '../../data/expenses.ts';
import { getLedgerView, type LedgerCategoryView } from '../../data/ledgers.ts';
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
import { groupByDay } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { periodOfKey } from '../../domain/period.ts';
import type { Recurring } from '../../domain/recurring.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SwipeRow } from '../../ui/SwipeRow.tsx';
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
}: HomeScreenProps) {
  const db = getDatabase();
  // The month (or year) picked with the arrows, for the ledger it was picked
  // on; switching ledger goes back to the current one.
  const [picked, setPicked] = useState<{ ledgerId: Id; key: PeriodKey } | null>(null);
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
    setPicked({ ledgerId: shownLedgerId, key: to });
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

      <CategoryTiles categories={view.categories} budgets={byCategory} spent={spentByCategory(expenses)} />

      {expenses.length === 0 && (
        <section className={styles.empty}>
          <p className={styles.emptyTitle}>
            {isCurrent ? `No expenses yet ${period.relative}` : `No expenses in ${period.label}`}
          </p>
          {isCurrent && <p className={styles.emptyHint}>Tap + to add your first one.</p>}
        </section>
      )}

      {groupByDay(expenses).map((day) => (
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
                onOpen={() => onEditExpense(expense, shownLedgerId)}
                onDelete={() => onDeleteExpense(expense)}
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
  onOpen: () => void;
  onDelete: () => void;
}

function ExpenseRow({ expense, category, recurring, onOpen, onDelete }: ExpenseRowProps) {
  const sub = category?.subcategories.find((s) => s.id === expense.subcategoryId);
  const categoryName = category?.category.name ?? 'Unknown category';
  const title = expense.note ?? sub?.name ?? categoryName;
  const details: string[] = [];
  if (expense.note !== null) details.push(categoryName, ...(sub ? [sub.name] : []));
  else if (sub) details.push(categoryName);
  if (expense.recurringId !== null) details.push(recurring?.every === 'year' ? 'Repeats yearly' : 'Repeats monthly');
  const detail = details.join(' · ');

  return (
    <li>
      <SwipeRow
        actions={[
          { label: 'Edit', icon: 'pencil', tone: 'accent', onAction: onOpen },
          { label: 'Delete', icon: 'trash', tone: 'danger', onAction: onDelete },
        ]}
      >
        <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpen}>
          <CategoryIcon
            icon={category?.category.icon ?? 'circle'}
            colour={category?.category.colour ?? 'slate'}
            repeats={expense.recurringId !== null}
          />
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>{title}</span>
            {detail && <span className={styles.rowDetail}>{detail}</span>}
          </span>
          <span className={styles.rowAmount}>{formatPence(expense.amount)}</span>
        </HapticButton>
      </SwipeRow>
    </li>
  );
}
