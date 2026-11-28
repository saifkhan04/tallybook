import type { IsoDate } from '../domain/dates.ts';
import type { Expense, Id } from '../domain/model.ts';
import {
  dueDates,
  recurringExpenseId,
  validateRecurring,
  type NewRecurring,
  type Recurring,
  type RecurringProblem,
} from '../domain/recurring.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { syncFields } from './rows.ts';

export class InvalidRecurringError extends Error {
  readonly problems: RecurringProblem[];
  constructor(problems: RecurringProblem[]) {
    super(`Invalid recurring payment: ${problems.join(', ')}`);
    this.name = 'InvalidRecurringError';
    this.problems = problems;
  }
}

/**
 * Saves a new recurring payment and adds any payments already due (the first
 * one, if it starts today or earlier). Returns the saved payment.
 */
export async function addRecurring(
  db: TallyDatabase,
  input: NewRecurring,
  today: IsoDate,
  now: Date,
): Promise<Recurring> {
  const problems = validateRecurring(input);
  if (problems.length > 0) throw new InvalidRecurringError(problems);

  const tables = [db.recurring, db.expenses, db.ledgerCategories, db.categories, db.subcategories];
  return db.transaction('rw', tables, async () => {
    const ledgerCategory = await db.ledgerCategories.get(input.ledgerCategoryId);
    if (!ledgerCategory || ledgerCategory.deletedAt !== null) throw new InvalidRecurringError(['category-missing']);
    // The category decides the kind; one that never repeats can't have a recurring payment.
    const category = await db.categories.get(ledgerCategory.categoryId);
    const kind = category?.recurring ?? null;
    if (kind === null) throw new InvalidRecurringError(['category-not-recurring']);
    if (input.subcategoryId !== null) {
      const sub = await db.subcategories.get(input.subcategoryId);
      if (!sub || sub.categoryId !== ledgerCategory.categoryId) throw new Error('Subcategory is not in this category');
    }
    const recurring: Recurring = { id: newId(), paused: false, kind, ...input, ...syncFields(now) };
    await db.recurring.add(recurring);
    await addDueExpenses(db, recurring, today, now);
    return recurring;
  });
}

/**
 * Adds every payment that has fallen due up to today and isn't saved yet, for
 * all active recurring payments. Safe to run any number of times: each added
 * expense has a predictable ID, so one that exists (even deleted) is skipped.
 * Returns how many expenses were added.
 */
export async function catchUpRecurring(db: TallyDatabase, today: IsoDate, now: Date): Promise<number> {
  return db.transaction('rw', [db.recurring, db.expenses], async () => {
    const active = (await db.recurring.toArray()).filter((r) => r.deletedAt === null && !r.paused);
    let added = 0;
    for (const recurring of active) added += await addDueExpenses(db, recurring, today, now);
    return added;
  });
}

async function addDueExpenses(db: TallyDatabase, recurring: Recurring, today: IsoDate, now: Date): Promise<number> {
  const dates = dueDates(recurring, today);
  if (dates.length === 0) return 0;
  const ids = dates.map((date) => recurringExpenseId(recurring.id, date));
  const existing = await db.expenses.bulkGet(ids);
  const missing: Expense[] = dates.flatMap((date, i) =>
    existing[i]
      ? []
      : [
          {
            id: ids[i]!,
            ledgerCategoryId: recurring.ledgerCategoryId,
            subcategoryId: recurring.subcategoryId,
            amount: recurring.amount,
            date,
            note: recurring.note,
            recurringId: recurring.id,
            ...syncFields(now),
          },
        ],
  );
  if (missing.length > 0) await db.expenses.bulkAdd(missing);
  return missing.length;
}

/** All recurring payments that aren't deleted. */
export async function listRecurring(db: TallyDatabase): Promise<Recurring[]> {
  return (await db.recurring.toArray()).filter((r) => r.deletedAt === null);
}

/**
 * Marks a recurring payment and every expense it added as deleted. The rows
 * stay, so the deletion syncs and the catch-up never adds those payments again.
 */
export async function deleteRecurring(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', [db.recurring, db.expenses], async () => {
    await db.recurring.update(id, { deletedAt: stamp, updatedAt: stamp });
    await db.expenses.where('recurringId').equals(id).modify({ deletedAt: stamp, updatedAt: stamp });
  });
}
