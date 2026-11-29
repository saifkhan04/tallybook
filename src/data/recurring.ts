import type { IsoDate } from '../domain/dates.ts';
import type { Category, Expense, Id, Ledger, Subcategory } from '../domain/model.ts';
import type { Pence } from '../domain/money.ts';
import {
  cleanRecurringName,
  dueDates,
  nextDueDate,
  recurringStatus,
  recurringExpenseId,
  validateRecurring,
  type NewRecurring,
  type Recurring,
  type RecurringProblem,
} from '../domain/recurring.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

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

  const tables = [db.recurring, db.expenses, db.ledgerCategories, db.subcategories];
  return db.transaction('rw', tables, async () => {
    await checkPlacement(db, input);
    const recurring: Recurring = {
      id: newId(),
      paused: false,
      ...input,
      name: cleanRecurringName(input.name),
      ...syncFields(now),
    };
    await db.recurring.add(recurring);
    await addDueExpenses(db, recurring, today, now);
    return recurring;
  });
}

/** The category must still be in its ledger, and the subcategory in that category. */
async function checkPlacement(db: TallyDatabase, input: NewRecurring): Promise<void> {
  const ledgerCategory = await db.ledgerCategories.get(input.ledgerCategoryId);
  if (!ledgerCategory || ledgerCategory.deletedAt !== null) throw new InvalidRecurringError(['category-missing']);
  if (input.subcategoryId !== null) {
    const sub = await db.subcategories.get(input.subcategoryId);
    if (!sub || sub.categoryId !== ledgerCategory.categoryId) throw new Error('Subcategory is not in this category');
  }
}

/**
 * Adds every payment that has fallen due up to today and isn't saved yet, for
 * all active recurring payments. Safe to run any number of times: each added
 * expense has a predictable ID, so one that exists (even deleted) is skipped.
 * Returns how many expenses were added. A category can be specified when
 * settling its payments before moving it to another ledger.
 */
export async function catchUpRecurring(
  db: TallyDatabase,
  today: IsoDate,
  now: Date,
  options: { ledgerCategoryId?: Id } = {},
): Promise<number> {
  return db.transaction('rw', [db.recurring, db.expenses], async () => {
    const active = (await db.recurring.toArray()).filter((r) =>
      live(r) && !r.paused && (options.ledgerCategoryId === undefined || r.ledgerCategoryId === options.ledgerCategoryId),
    );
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
            note: recurring.name,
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

/** Stops adding a recurring payment's payments until it's resumed. */
export async function pauseRecurring(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  await db.recurring.update(id, { paused: true, updatedAt: now.toISOString() });
}

/**
 * Starts a paused recurring payment again. Payments that fell due while it
 * was paused stay skipped: each gets a deleted placeholder, so the catch-up
 * doesn't add them now.
 */
export async function resumeRecurring(db: TallyDatabase, id: Id, today: IsoDate, now: Date): Promise<void> {
  await db.transaction('rw', [db.recurring, db.expenses], async () => {
    const recurring = await db.recurring.get(id);
    if (!recurring) return;
    const stamp = now.toISOString();
    const dates = dueDates(recurring, today);
    const ids = dates.map((date) => recurringExpenseId(id, date));
    const existing = await db.expenses.bulkGet(ids);
    const skipped: Expense[] = dates.flatMap((date, i) =>
      existing[i]
        ? []
        : [
            {
              id: ids[i]!,
              ledgerCategoryId: recurring.ledgerCategoryId,
              subcategoryId: recurring.subcategoryId,
              amount: recurring.amount,
              date,
              note: recurring.name,
              recurringId: id,
              ...syncFields(now),
              deletedAt: stamp,
            },
          ],
    );
    if (skipped.length > 0) await db.expenses.bulkAdd(skipped);
    await db.recurring.update(id, { paused: false, updatedAt: stamp });
  });
}

/** Sets or clears a recurring payment's last date. Ending it today means no more payments. */
export async function setRecurringEndDate(db: TallyDatabase, id: Id, endDate: IsoDate | null, now: Date): Promise<void> {
  await db.recurring.update(id, { endDate, updatedAt: now.toISOString() });
}

/** Removes a recurring payment but keeps the payments it already added, as normal spending. */
export async function removeRecurring(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.recurring.update(id, { deletedAt: stamp, updatedAt: stamp });
}

/** Brings back a removed recurring payment, for Undo. */
export async function restoreRecurring(db: TallyDatabase, id: Id, now: Date): Promise<void> {
  await db.recurring.update(id, { deletedAt: null, updatedAt: now.toISOString() });
}

/**
 * Changes a recurring payment from its next payment onwards; payments already
 * added keep their amount and date. `input.startDate` is the next payment.
 *
 * If the schedule stays the same (same frequency, same next date), the
 * payment is changed in place. If it changes, the old schedule is closed
 * (removed, keeping its past payments) and a new one starts on the given
 * date, which must be after today. Returns the recurring payment that now
 * holds the schedule.
 *
 * With `movePast`, the expenses it already added move to its new category
 * (and subcategory) too; otherwise they stay where they were.
 */
export async function updateRecurring(
  db: TallyDatabase,
  id: Id,
  input: NewRecurring,
  today: IsoDate,
  now: Date,
  options: { movePast?: boolean } = {},
): Promise<Recurring> {
  const problems = validateRecurring(input);
  if (problems.length > 0) throw new InvalidRecurringError(problems);

  const tables = [db.recurring, db.expenses, db.ledgerCategories, db.subcategories];
  return db.transaction('rw', tables, async () => {
    const existing = await db.recurring.get(id);
    if (!existing || existing.deletedAt !== null) throw new Error('This recurring payment no longer exists');
    await checkPlacement(db, input);

    const stamp = now.toISOString();
    if (options.movePast && input.ledgerCategoryId !== existing.ledgerCategoryId) {
      await db.expenses
        .where('recurringId')
        .equals(id)
        .modify({ ledgerCategoryId: input.ledgerCategoryId, subcategoryId: input.subcategoryId, updatedAt: stamp });
    }
    const fields = { ...input, name: cleanRecurringName(input.name) };
    const sameSchedule = input.every === existing.every && input.startDate === nextDueDate(existing, today);
    if (sameSchedule) {
      const changed: Recurring = { ...existing, ...fields, startDate: existing.startDate, updatedAt: stamp };
      await db.recurring.put(changed);
      return changed;
    }

    if (input.startDate <= today) throw new InvalidRecurringError(['date-invalid']);
    await db.recurring.update(id, { deletedAt: stamp, updatedAt: stamp });
    const replacement: Recurring = { id: newId(), paused: existing.paused, ...fields, ...syncFields(now) };
    await db.recurring.add(replacement);
    return replacement;
  });
}

/** A recurring payment with the names and look a list needs. */
export interface RecurringView {
  recurring: Recurring;
  ledger: Ledger;
  category: Category;
  subcategory: Subcategory | null;
  /** "Rent". */
  name: string;
}

async function toViews(db: TallyDatabase, rules: Recurring[]): Promise<RecurringView[]> {
  const ledgerCategories = await db.ledgerCategories.bulkGet(rules.map((r) => r.ledgerCategoryId));
  const [ledgers, categories, subcategories] = await Promise.all([
    db.ledgers.bulkGet(ledgerCategories.map((lc) => lc?.ledgerId ?? '')),
    db.categories.bulkGet(ledgerCategories.map((lc) => lc?.categoryId ?? '')),
    db.subcategories.bulkGet(rules.map((r) => r.subcategoryId ?? '')),
  ]);
  return rules.flatMap((recurring, i) => {
    const ledger = ledgers[i];
    const category = categories[i];
    if (!ledger || !category) return [];
    const subcategory = recurring.subcategoryId === null ? null : (subcategories[i] ?? null);
    return [{ recurring, ledger, category, subcategory, name: recurring.name }];
  });
}

/** Every recurring payment that isn't removed, with its ledger and category. */
export async function listRecurringViews(db: TallyDatabase): Promise<RecurringView[]> {
  return toViews(db, await listRecurring(db));
}

/** One recurring payment with its ledger and category, and what it has paid so far, or undefined if removed. */
export async function getRecurringView(
  db: TallyDatabase,
  id: Id,
): Promise<(RecurringView & { paid: Pence; payments: number }) | undefined> {
  const recurring = await db.recurring.get(id);
  if (!recurring || recurring.deletedAt !== null) return undefined;
  const [view] = await toViews(db, [recurring]);
  if (!view) return undefined;
  const payments = (await db.expenses.where('recurringId').equals(id).toArray()).filter((e) => e.deletedAt === null);
  return { ...view, paid: payments.reduce((sum, e) => sum + e.amount, 0), payments: payments.length };
}

/**
 * The recurring payments in a category, in every ledger it's in, that haven't
 * ended, soonest first (paused ones last).
 */
export async function listCategoryRecurring(db: TallyDatabase, categoryId: Id, today: IsoDate): Promise<RecurringView[]> {
  const placements = new Set(
    (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).filter(live).map((lc) => lc.id),
  );
  const running = (await listRecurring(db)).filter(
    (r) => placements.has(r.ledgerCategoryId) && recurringStatus(r, today) !== 'ended',
  );
  const next = (r: Recurring) => (r.paused ? '9999' : (nextDueDate(r, today) ?? '9999'));
  running.sort((a, b) => next(a).localeCompare(next(b)) || a.name.localeCompare(b.name));
  return toViews(db, running);
}

/** The names of payments that haven't ended and use a subcategory, so removing it can say which. */
export async function paymentsUsingSubcategory(db: TallyDatabase, subcategoryId: Id, today: IsoDate): Promise<string[]> {
  return (await listRecurring(db))
    .filter((r) => r.subcategoryId === subcategoryId && recurringStatus(r, today) !== 'ended')
    .map((r) => r.name);
}

/** A payment ended on the way to something else, with the end date it had, for Undo. */
export interface EndedPayment {
  id: Id;
  endDate: IsoDate | null;
}

/**
 * Ends the payments in these ledger categories that haven't ended yet, today:
 * no more are added. Expenses they added stay. Returns what they were, for Undo.
 * Call inside a transaction that includes `db.recurring`.
 */
export async function endRunningPayments(
  db: TallyDatabase,
  ledgerCategoryIds: readonly Id[],
  today: IsoDate,
  now: Date,
): Promise<EndedPayment[]> {
  const ids = new Set(ledgerCategoryIds);
  const running = (await listRecurring(db)).filter(
    (r) => ids.has(r.ledgerCategoryId) && recurringStatus(r, today) !== 'ended',
  );
  const stamp = now.toISOString();
  for (const r of running) await db.recurring.update(r.id, { endDate: today, updatedAt: stamp });
  return running.map((r) => ({ id: r.id, endDate: r.endDate }));
}

/** Undoes `endRunningPayments`. */
export async function restoreEndedPayments(db: TallyDatabase, ended: readonly EndedPayment[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  for (const e of ended) await db.recurring.update(e.id, { endDate: e.endDate, updatedAt: stamp });
}
