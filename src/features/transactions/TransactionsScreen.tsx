import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { firstExpenseDateAnywhere, listTransactions } from '../../data/expenses.ts';
import { listLedgers } from '../../data/ledgers.ts';
import { listRecurring } from '../../data/recurring.ts';
import { periodKey } from '../../domain/budget.ts';
import { formatDay, type IsoDate } from '../../domain/dates.ts';
import { describeExpense, groupByDay } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { periodBounds, periodOptions } from '../../domain/period.ts';
import { ExpenseList } from '../../ui/ExpenseList.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './TransactionsScreen.module.css';

/** What Transactions is filtered to. `ledgerId` null means all ledgers; `categoryId` null all categories. */
export interface TransactionsChoice {
  ledgerId: Id | null;
  /** `YYYY-MM` for a month, `YYYY` for a whole year. */
  period: string;
  categoryId: Id | null;
}

export interface TransactionsScreenProps {
  today: IsoDate;
  /** The ledger shown on home: Transactions starts on it. */
  homeLedgerId: Id;
  /** The filters chosen so far, or null to start from home's ledger and its current period. */
  choice: TransactionsChoice | null;
  onChoose: (choice: TransactionsChoice) => void;
  onEditExpense: (expense: Expense, ledgerId: Id) => void;
  onDeleteExpense: (expense: Expense) => void;
}

/** Every expense for a month or year, in one ledger or all of them, optionally for one category. */
export function TransactionsScreen({
  today,
  homeLedgerId,
  choice,
  onChoose,
  onEditExpense,
  onDeleteExpense,
}: TransactionsScreenProps) {
  const db = getDatabase();
  // Everything comes from one query, so changing a filter swaps the list in one step.
  const data = useLiveQuery(async () => {
    const [ledgers, ledgerCategories, categories, subcategories, recurring, firstDate] = await Promise.all([
      listLedgers(db),
      db.ledgerCategories.toArray(),
      db.categories.toArray(),
      db.subcategories.toArray(),
      listRecurring(db),
      firstExpenseDateAnywhere(db),
    ]);
    const home = ledgers.find((l) => l.id === homeLedgerId) ?? ledgers[0];
    const current: TransactionsChoice = choice ?? {
      ledgerId: home?.id ?? null,
      period: home ? periodKey(home.period, today) : today.slice(0, 7),
      categoryId: null,
    };
    const { first, last } = periodBounds(current.period);
    const expenses = await listTransactions(db, { first, last, ledgerId: current.ledgerId, categoryId: current.categoryId });
    return { current, ledgers, ledgerCategories, categories, subcategories, recurring, firstDate, expenses };
  }, [db, homeLedgerId, today, choice]);
  if (!data) return null;

  const { current, ledgers, ledgerCategories, categories, subcategories, recurring, firstDate, expenses } = data;
  const live = <T extends { deletedAt: string | null }>(row: T) => row.deletedAt === null;
  const ledgerById = new Map(ledgers.map((l) => [l.id, l]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const lcById = new Map(ledgerCategories.map((lc) => [lc.id, lc]));
  const subById = new Map(subcategories.map((s) => [s.id, s]));
  const recurringById = new Map(recurring.map((r) => [r.id, r]));

  // Categories to filter by: the chosen ledger's, or every category in any ledger.
  const categoryChoices = [
    ...new Map(
      ledgerCategories
        .filter((lc) => live(lc) && (current.ledgerId === null || lc.ledgerId === current.ledgerId))
        .filter((lc) => ledgerById.has(lc.ledgerId))
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .flatMap((lc) => {
          const category = categoryById.get(lc.categoryId);
          return category && live(category) && !category.archived ? [[category.id, category] as const] : [];
        }),
    ).values(),
  ];
  if (current.ledgerId === null) categoryChoices.sort((a, b) => a.name.localeCompare(b.name));
  const periods = periodOptions(firstDate, today);
  const range = periodBounds(current.period);
  const total = sumPence(expenses.map((e) => e.amount));
  const ledgersUsed = new Set(expenses.map((e) => lcById.get(e.ledgerCategoryId)?.ledgerId)).size;
  const choose = (change: Partial<TransactionsChoice>) => {
    window.scrollTo({ top: 0 });
    onChoose({ ...current, ...change });
  };

  return (
    <main key={`${current.ledgerId}/${current.period}/${current.categoryId}`} className={styles.screen}>
      <h1 className={styles.title}>Transactions</h1>

      <div className={styles.chips}>
        <Chip
          label="Ledger"
          value={current.ledgerId ?? ''}
          shown={current.ledgerId === null ? 'All ledgers' : (ledgerById.get(current.ledgerId)?.name ?? 'Ledger')}
          options={[{ value: '', label: 'All ledgers' }, ...ledgers.map((l) => ({ value: l.id, label: l.name }))]}
          onChange={(value) => {
            const ledgerId = value === '' ? null : value;
            // Keep the category only if the new ledger has it.
            const keepsCategory =
              current.categoryId === null ||
              ledgerId === null ||
              ledgerCategories.some((lc) => lc.ledgerId === ledgerId && lc.categoryId === current.categoryId && live(lc));
            choose({ ledgerId, categoryId: keepsCategory ? current.categoryId : null });
          }}
        />
        <Chip
          label="Month or year"
          value={current.period}
          shown={periods.find((p) => p.key === current.period)?.label ?? range.label}
          options={periods.map((p) => ({ value: p.key, label: p.label }))}
          onChange={(period) => choose({ period })}
        />
        <Chip
          label="Category"
          value={current.categoryId ?? ''}
          shown={current.categoryId === null ? 'All categories' : (categoryById.get(current.categoryId)?.name ?? 'Category')}
          options={[{ value: '', label: 'All categories' }, ...categoryChoices.map((c) => ({ value: c.id, label: c.name }))]}
          onChange={(value) => choose({ categoryId: value === '' ? null : value })}
        />
      </div>

      <p className={styles.summary}>
        {expenses.length === 1 ? '1 expense' : `${expenses.length} expenses`} · {formatPence(total)}
        {current.ledgerId === null && ledgersUsed > 0 && ` · ${ledgersUsed === 1 ? '1 ledger' : `${ledgersUsed} ledgers`}`}
      </p>

      {expenses.length === 0 ? (
        <p className={styles.empty}>No expenses in {range.label} with these filters.</p>
      ) : (
        <ExpenseList
          sections={groupByDay(expenses).map((day) => ({
            key: day.date,
            title: formatDay(day.date, today),
            total: formatPence(sumPence(day.items.map((e) => e.amount))),
            rows: day.items.map((expense) => {
              const lc = lcById.get(expense.ledgerCategoryId);
              const category = lc ? categoryById.get(lc.categoryId) : undefined;
              const ledger = lc ? ledgerById.get(lc.ledgerId) : undefined;
              const text = describeExpense(expense, {
                category: category?.name ?? 'Unknown category',
                subcategory: expense.subcategoryId ? (subById.get(expense.subcategoryId)?.name ?? null) : null,
                repeats: expense.recurringId === null ? null : (recurringById.get(expense.recurringId)?.every ?? 'month'),
              });
              // With all ledgers, each row says its category and ledger instead, as in the mock-up.
              const repeatsText = expense.recurringId === null ? null : text.detail.split(' · ').at(-1);
              const allLedgersDetail = [category?.name, ledger?.name, repeatsText].filter(Boolean).join(' · ');
              return {
                id: expense.id,
                title: text.title,
                detail: current.ledgerId === null ? allLedgersDetail : text.detail,
                amount: formatPence(expense.amount),
                icon: category?.icon ?? 'circle',
                colour: category?.colour ?? 'slate',
                repeats: expense.recurringId !== null,
              };
            }),
          }))}
          onOpen={(id) => {
            const expense = expenses.find((e) => e.id === id);
            const ledgerId = expense ? lcById.get(expense.ledgerCategoryId)?.ledgerId : undefined;
            if (expense && ledgerId) onEditExpense(expense, ledgerId);
          }}
          onDelete={(id) => {
            const expense = expenses.find((e) => e.id === id);
            if (expense) onDeleteExpense(expense);
          }}
        />
      )}
    </main>
  );
}

interface ChipProps {
  /** What the chip filters, for screen readers. */
  label: string;
  value: string;
  /** The chosen option's name, shown on the chip. */
  shown: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

/** A filter chip. A transparent native <select> covers it, so the iPhone shows its own menu. */
function Chip({ label, value, shown, options, onChange }: ChipProps) {
  return (
    <label className={styles.chip}>
      <span className={styles.chipFace} aria-hidden="true">
        {shown}
        <Icon name="chevron-down" size={14} strokeWidth={2.5} />
      </span>
      <select
        aria-label={label}
        className={styles.chipSelect}
        value={value}
        onChange={(event) => {
          // Let go of focus once a choice is made, so the chip doesn't stay highlighted.
          event.target.blur();
          onChange(event.target.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
