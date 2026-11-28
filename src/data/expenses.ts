import { monthRange, type IsoDate, type IsoMonth } from '../domain/dates.ts';
import { validateExpense, type ExpenseProblem, type NewExpense } from '../domain/expense.ts';
import type { Expense, Id, Ledger } from '../domain/model.ts';
import { sumPence, type Pence } from '../domain/money.ts';
import { periodContaining } from '../domain/period.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { syncFields } from './rows.ts';

export class InvalidExpenseError extends Error {
  readonly problems: ExpenseProblem[];
  constructor(problems: ExpenseProblem[]) {
    super(`Invalid expense: ${problems.join(', ')}`);
    this.name = 'InvalidExpenseError';
    this.problems = problems;
  }
}

/** Validates and saves a new expense, and returns it. */
export async function addExpense(db: TallyDatabase, input: NewExpense, now: Date): Promise<Expense> {
  const problems = validateExpense(input);
  if (problems.length > 0) throw new InvalidExpenseError(problems);

  return db.transaction('rw', [db.expenses, db.ledgerCategories, db.subcategories], async () => {
    const ledgerCategory = await db.ledgerCategories.get(input.ledgerCategoryId);
    if (!ledgerCategory || ledgerCategory.deletedAt !== null) throw new InvalidExpenseError(['category-missing']);
    if (input.subcategoryId !== null) {
      const sub = await db.subcategories.get(input.subcategoryId);
      if (!sub || sub.categoryId !== ledgerCategory.categoryId) throw new Error('Subcategory is not in this category');
    }
    const expense: Expense = { id: newId(), recurringId: null, ...input, ...syncFields(now) };
    await db.expenses.add(expense);
    return expense;
  });
}

/**
 * Changes an expense: amount, category, subcategory, date and note. It keeps
 * its ID and, for a payment added by a recurring payment, that link, so the
 * recurring payment itself is unchanged. Returns the saved expense.
 */
export async function updateExpense(db: TallyDatabase, id: Id, input: NewExpense, now: Date): Promise<Expense> {
  const problems = validateExpense(input);
  if (problems.length > 0) throw new InvalidExpenseError(problems);

  return db.transaction('rw', [db.expenses, db.ledgerCategories, db.subcategories], async () => {
    const existing = await db.expenses.get(id);
    if (!existing || existing.deletedAt !== null) throw new Error('This expense no longer exists');
    const ledgerCategory = await db.ledgerCategories.get(input.ledgerCategoryId);
    if (!ledgerCategory || ledgerCategory.deletedAt !== null) throw new InvalidExpenseError(['category-missing']);
    if (input.subcategoryId !== null) {
      const sub = await db.subcategories.get(input.subcategoryId);
      if (!sub || sub.categoryId !== ledgerCategory.categoryId) throw new Error('Subcategory is not in this category');
    }
    const expense: Expense = { ...existing, ...input, updatedAt: now.toISOString() };
    await db.expenses.put(expense);
    return expense;
  });
}

/** Brings back a deleted expense, for Undo. */
export async function restoreExpense(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  await db.expenses.update(id, { deletedAt: null, updatedAt: now.toISOString() });
}

/** A ledger's expenses in one month, newest first, leaving out deleted ones. */
export function listMonthExpenses(db: TallyDatabase, ledgerId: Id, month: IsoMonth): Promise<Expense[]> {
  const { first, last } = monthRange(month);
  return listExpensesBetween(db, ledgerId, first, last);
}

/** A ledger's expenses from `first` to `last` (both included), newest first, leaving out deleted ones. */
export async function listExpensesBetween(
  db: TallyDatabase,
  ledgerId: Id,
  first: IsoDate,
  last: IsoDate,
): Promise<Expense[]> {
  const ledgerCategoryIds = new Set(
    (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).map((lc) => lc.id),
  );
  const expenses = await db.expenses.where('date').between(first, last, true, true).toArray();
  return expenses
    .filter((e) => e.deletedAt === null && ledgerCategoryIds.has(e.ledgerCategoryId))
    .sort((a, b) => (a.date === b.date ? b.updatedAt.localeCompare(a.updatedAt) : b.date.localeCompare(a.date)));
}

/** How much each ledger has spent in its current month or year, keyed by ledger ID. */
export async function spentThisPeriod(db: TallyDatabase, ledgers: Ledger[], today: IsoDate): Promise<Map<Id, Pence>> {
  const totals = await Promise.all(
    ledgers.map(async (ledger) => {
      const { first, last } = periodContaining(ledger.period, today);
      const expenses = await listExpensesBetween(db, ledger.id, first, last);
      return [ledger.id, sumPence(expenses.map((e) => e.amount))] as const;
    }),
  );
  return new Map(totals);
}

/** The date of a ledger's earliest expense that isn't deleted, or null if it has none. */
export async function firstExpenseDate(db: TallyDatabase, ledgerId: Id): Promise<IsoDate | null> {
  const ledgerCategoryIds = new Set(
    (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).map((lc) => lc.id),
  );
  const first = await db.expenses
    .orderBy('date')
    .filter((e) => e.deletedAt === null && ledgerCategoryIds.has(e.ledgerCategoryId))
    .first();
  return first?.date ?? null;
}

/** Marks an expense as deleted (kept as a row so the deletion can sync). */
export async function deleteExpense(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.expenses.update(id, { deletedAt: stamp, updatedAt: stamp });
}

/** One ledger category's expenses from `first` to `last` (both included), newest first, leaving out deleted ones. */
export async function listCategoryExpenses(
  db: TallyDatabase,
  ledgerCategoryId: Id,
  first: IsoDate,
  last: IsoDate,
): Promise<Expense[]> {
  const expenses = await db.expenses
    .where('[ledgerCategoryId+date]')
    .between([ledgerCategoryId, first], [ledgerCategoryId, last], true, true)
    .toArray();
  return expenses
    .filter((e) => e.deletedAt === null)
    .sort((a, b) => (a.date === b.date ? b.updatedAt.localeCompare(a.updatedAt) : b.date.localeCompare(a.date)));
}

/** The date of a ledger category's earliest expense that isn't deleted, or null if it has none. */
export async function firstCategoryExpenseDate(db: TallyDatabase, ledgerCategoryId: Id): Promise<IsoDate | null> {
  const first = await db.expenses
    .where('[ledgerCategoryId+date]')
    .between([ledgerCategoryId, ''], [ledgerCategoryId, '￿'])
    .filter((e) => e.deletedAt === null)
    .first();
  return first?.date ?? null;
}

/** What Transactions shows: a date range, and optionally one ledger and one category (in any ledger it's in). */
export interface TransactionsFilter {
  first: IsoDate;
  last: IsoDate;
  ledgerId: Id | null;
  categoryId: Id | null;
}

/** Expenses for Transactions, newest first, leaving out deleted ones. */
export async function listTransactions(db: TallyDatabase, filter: TransactionsFilter): Promise<Expense[]> {
  const ledgerCategories = (await db.ledgerCategories.toArray()).filter(
    (lc) =>
      (filter.ledgerId === null || lc.ledgerId === filter.ledgerId) &&
      (filter.categoryId === null || lc.categoryId === filter.categoryId),
  );
  const allowed = new Set(ledgerCategories.map((lc) => lc.id));
  const expenses = await db.expenses.where('date').between(filter.first, filter.last, true, true).toArray();
  return expenses
    .filter((e) => e.deletedAt === null && allowed.has(e.ledgerCategoryId))
    .sort((a, b) => (a.date === b.date ? b.updatedAt.localeCompare(a.updatedAt) : b.date.localeCompare(a.date)));
}

/** The date of the earliest expense in any ledger, or null if there are none. */
export async function firstExpenseDateAnywhere(db: TallyDatabase): Promise<IsoDate | null> {
  const first = await db.expenses
    .orderBy('date')
    .filter((e) => e.deletedAt === null)
    .first();
  return first?.date ?? null;
}
