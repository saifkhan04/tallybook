import { monthRange, type IsoMonth } from '../domain/dates.ts';
import { validateExpense, type ExpenseProblem, type NewExpense } from '../domain/expense.ts';
import type { Expense, Id } from '../domain/model.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { syncFields } from './seed.ts';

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

/** A ledger's expenses in one month, newest first, leaving out deleted ones. */
export async function listMonthExpenses(db: TallyDatabase, ledgerId: Id, month: IsoMonth): Promise<Expense[]> {
  const ledgerCategoryIds = new Set(
    (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).map((lc) => lc.id),
  );
  const { first, last } = monthRange(month);
  const expenses = await db.expenses.where('date').between(first, last, true, true).toArray();
  return expenses
    .filter((e) => e.deletedAt === null && ledgerCategoryIds.has(e.ledgerCategoryId))
    .sort((a, b) => (a.date === b.date ? b.updatedAt.localeCompare(a.updatedAt) : b.date.localeCompare(a.date)));
}
