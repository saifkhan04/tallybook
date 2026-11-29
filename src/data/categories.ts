import { periodKey } from '../domain/budget.ts';
import { checkName, cleanName, type NameProblem } from '../domain/category.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { Category, CategoryColour, Id, Ledger, Subcategory } from '../domain/model.ts';
import { recurringStatus } from '../domain/recurring.ts';
import { dropZeroBudgets, restoreBudgets, zeroBudgets, type BudgetSnapshot } from './budgets.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import {
  endRunningPayments,
  listCategoryRecurring,
  restoreEndedPayments,
  type EndedPayment,
  type RecurringView,
} from './recurring.ts';
import { live, syncFields } from './rows.ts';

/** A change that can't be made, with why. */
export class CategoryChangeError extends Error {
  readonly problem: NameProblem | 'in-use' | 'not-found';
  /** For 'in-use', how many expenses it has. */
  readonly count: number;
  constructor(problem: CategoryChangeError['problem'], count = 0) {
    super(`Category change refused: ${problem}`);
    this.name = 'CategoryChangeError';
    this.problem = problem;
    this.count = count;
  }
}

/** A category in the shared list, with the ledgers it's in and how many subcategories it has. */
export interface CategoryListItem {
  category: Category;
  ledgers: Ledger[];
  subcategoryCount: number;
}

/** What the category editor shows. */
export interface CategoryEditView extends CategoryListItem {
  subcategories: Subcategory[];
  /** Its bills and subscriptions that haven't ended (paused ones too), soonest first. */
  payments: RecurringView[];
  /** Its expenses and recurring payments in any ledger, ended ones included; with none it can be deleted. */
  usage: { expenses: number; recurring: number };
}

/**
 * What a category is made of when created or edited. Whether it repeats isn't
 * editable: Bills and Subscriptions keep theirs, and new categories are one-off.
 */
export interface CategoryFields {
  name: string;
  icon: string;
  colour: CategoryColour;
}

const bySortOrder = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;

async function ledgersByCategory(db: TallyDatabase): Promise<Map<Id, Ledger[]>> {
  const [ledgers, ledgerCategories] = await Promise.all([db.ledgers.toArray(), db.ledgerCategories.toArray()]);
  const shown = new Map(ledgers.filter((l) => live(l) && !l.archived).map((l) => [l.id, l]));
  const result = new Map<Id, Ledger[]>();
  for (const lc of ledgerCategories.filter((lc) => live(lc) && !lc.archived)) {
    const ledger = shown.get(lc.ledgerId);
    if (!ledger) continue;
    const list = result.get(lc.categoryId) ?? [];
    if (!list.includes(ledger)) list.push(ledger);
    result.set(lc.categoryId, list);
  }
  for (const list of result.values()) list.sort(bySortOrder);
  return result;
}

/** Every category in the shared list, archived ones included, in their order. */
export async function listCategories(db: TallyDatabase): Promise<CategoryListItem[]> {
  const [categories, subcategories, ledgers] = await Promise.all([
    db.categories.toArray(),
    db.subcategories.toArray(),
    ledgersByCategory(db),
  ]);
  return categories
    .filter(live)
    .sort(bySortOrder)
    .map((category) => ({
      category,
      ledgers: ledgers.get(category.id) ?? [],
      subcategoryCount: subcategories.filter((s) => s.categoryId === category.id && live(s) && !s.archived).length,
    }));
}

/** How many of a category's recurring payments haven't ended. */
/** How many expenses and recurring payments a category has, in any ledger. */
async function categoryUsage(db: TallyDatabase, categoryId: Id): Promise<{ expenses: number; recurring: number }> {
  const ids = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).map((lc) => lc.id);
  const [expenses, recurring] = await Promise.all([
    db.expenses.where('ledgerCategoryId').anyOf(ids).filter(live).count(),
    db.recurring.where('ledgerCategoryId').anyOf(ids).filter(live).count(),
  ]);
  return { expenses, recurring };
}

export async function getCategoryEditView(
  db: TallyDatabase,
  categoryId: Id,
  today: IsoDate,
): Promise<CategoryEditView | undefined> {
  const category = await db.categories.get(categoryId);
  if (!category || !live(category)) return undefined;
  const [subcategories, ledgers, payments, usage] = await Promise.all([
    db.subcategories.where('categoryId').equals(categoryId).toArray(),
    ledgersByCategory(db),
    listCategoryRecurring(db, categoryId, today),
    categoryUsage(db, categoryId),
  ]);
  const shown = subcategories.filter((s) => live(s) && !s.archived).sort(bySortOrder);
  const inLedgers = ledgers.get(categoryId) ?? [];
  return {
    category,
    ledgers: inLedgers,
    subcategoryCount: shown.length,
    subcategories: shown,
    payments,
    usage,
  };
}

async function otherCategoryNames(db: TallyDatabase, exceptId: Id | null): Promise<string[]> {
  return (await db.categories.toArray()).filter((c) => live(c) && c.id !== exceptId).map((c) => c.name);
}

/** Adds a category to the end of the shared list, and to the end of each of `ledgerIds`. */
export async function createCategory(
  db: TallyDatabase,
  fields: CategoryFields,
  ledgerIds: readonly Id[],
  now: Date,
): Promise<Category> {
  return db.transaction('rw', db.categories, db.ledgerCategories, db.budgets, async () => {
    const problem = checkName(fields.name, await otherCategoryNames(db, null));
    if (problem) throw new CategoryChangeError(problem);
    const all = await db.categories.toArray();
    const category: Category = {
      id: newId(),
      name: cleanName(fields.name),
      icon: fields.icon,
      colour: fields.colour,
      sortOrder: Math.max(-1, ...all.map((c) => c.sortOrder)) + 1,
      archived: false,
      ...syncFields(now),
    };
    await db.categories.add(category);
    for (const ledgerId of ledgerIds) await addCategoryToLedger(db, category.id, ledgerId, now);
    return category;
  });
}

/**
 * Puts a category at the end of a ledger's categories, with no budget there
 * yet. Nothing happens if it's already there. If it was taken out of the
 * ledger before, it comes back with its past expenses and its budget.
 */
export async function addCategoryToLedger(db: TallyDatabase, categoryId: Id, ledgerId: Id, now: Date): Promise<void> {
  await db.transaction('rw', db.ledgerCategories, db.budgets, async () => {
    const inLedger = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).filter(live);
    const existing = inLedger.find((lc) => lc.categoryId === categoryId);
    if (existing?.archived) {
      const sortOrder = Math.max(-1, ...inLedger.filter((lc) => !lc.archived).map((lc) => lc.sortOrder)) + 1;
      await db.ledgerCategories.update(existing.id, { archived: false, sortOrder, updatedAt: now.toISOString() });
      await dropZeroBudgets(db, [existing.id], now);
      return;
    }
    if (existing) return;
    await db.ledgerCategories.add({
      id: newId(),
      ledgerId,
      categoryId,
      sortOrder: Math.max(-1, ...inLedger.map((lc) => lc.sortOrder)) + 1,
      archived: false,
      ...syncFields(now),
    });
  });
}

/** Changes a category's name, icon or colour. */
export async function updateCategory(
  db: TallyDatabase,
  categoryId: Id,
  changes: Partial<CategoryFields>,
  now: Date,
): Promise<void> {
  await db.transaction('rw', db.categories, async () => {
    const category = await db.categories.get(categoryId);
    if (!category || !live(category)) throw new CategoryChangeError('not-found');
    const update: Partial<Category> = { updatedAt: now.toISOString() };
    if (changes.name !== undefined) {
      const problem = checkName(changes.name, await otherCategoryNames(db, categoryId));
      if (problem) throw new CategoryChangeError(problem);
      update.name = cleanName(changes.name);
    }
    if (changes.icon !== undefined) update.icon = changes.icon;
    if (changes.colour !== undefined) update.colour = changes.colour;
    await db.categories.update(categoryId, update);
  });
}

/** What archiving replaced, so Undo can put it back exactly. */
export interface ArchiveSnapshot {
  budgets: BudgetSnapshot[];
  endedPayments: EndedPayment[];
}

/**
 * Archives a category: it leaves quick add and every ledger's tiles, and its
 * budget is 0 from this month (or year) on, so earlier periods keep theirs.
 * Recurring payments still running in it end today; what they added stays.
 * Returns what it replaced, so Undo can put it back exactly.
 */
export async function archiveCategory(
  db: TallyDatabase,
  categoryId: Id,
  today: IsoDate,
  now: Date,
): Promise<ArchiveSnapshot> {
  return db.transaction('rw', [db.categories, db.ledgerCategories, db.ledgers, db.recurring, db.budgets], async () => {
    const ledgerCategories = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).filter(
      (lc) => live(lc) && !lc.archived,
    );
    const placements = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).filter(live);
    const endedPayments = await endRunningPayments(db, placements.map((lc) => lc.id), today, now);
    const items = [];
    for (const lc of ledgerCategories) {
      const ledger = await db.ledgers.get(lc.ledgerId);
      if (ledger) items.push({ ledgerCategoryId: lc.id, key: periodKey(ledger.period, today) });
    }
    const budgets = await zeroBudgets(db, items, now);
    await db.categories.update(categoryId, { archived: true, updatedAt: now.toISOString() });
    return { budgets, endedPayments };
  });
}

/**
 * Brings back an archived category. With the budgets archiving replaced (for
 * Undo) they're put back exactly; otherwise the 0 budget archiving set is
 * removed, so the budget before it applies again.
 */
export async function restoreCategory(
  db: TallyDatabase,
  categoryId: Id,
  now: Date,
  snapshot?: ArchiveSnapshot,
): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', [db.categories, db.ledgerCategories, db.budgets, db.recurring], async () => {
    if (snapshot) {
      await restoreBudgets(db, snapshot.budgets, now);
      await restoreEndedPayments(db, snapshot.endedPayments, now);
    } else {
      // Not where it was taken out of a ledger on its own: that stays out.
      const ids = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray())
        .filter((lc) => live(lc) && !lc.archived)
        .map((lc) => lc.id);
      await dropZeroBudgets(db, ids, now);
    }
    await db.categories.update(categoryId, { archived: false, updatedAt: stamp });
  });
}

/**
 * Deletes a category that has never had an expense or recurring payment, with
 * its subcategories, its place in ledgers and its budgets. Returns the time
 * stamped on them, for Undo. One with spending can only be archived.
 */
export async function deleteCategory(db: TallyDatabase, categoryId: Id, now: Date): Promise<string> {
  const stamp = now.toISOString();
  const tables = [db.categories, db.subcategories, db.ledgerCategories, db.expenses, db.recurring, db.budgets];
  await db.transaction('rw', tables, async () => {
    const usage = await categoryUsage(db, categoryId);
    if (usage.expenses + usage.recurring > 0) throw new CategoryChangeError('in-use', usage.expenses);
    const gone = { deletedAt: stamp, updatedAt: stamp };
    const ledgerCategoryIds = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray())
      .filter(live)
      .map((lc) => lc.id);
    await db.budgets.where('ledgerCategoryId').anyOf(ledgerCategoryIds).filter(live).modify(gone);
    await db.ledgerCategories.where('id').anyOf(ledgerCategoryIds).modify(gone);
    await db.subcategories.where('categoryId').equals(categoryId).filter(live).modify(gone);
    await db.categories.update(categoryId, gone);
  });
  return stamp;
}

/** Undoes `deleteCategory`: brings back the rows it deleted at `stamp`. */
export async function undoDeleteCategory(db: TallyDatabase, categoryId: Id, stamp: string, now: Date): Promise<void> {
  const back = { deletedAt: null, updatedAt: now.toISOString() };
  const deletedThen = <T extends { deletedAt: string | null }>(row: T) => row.deletedAt === stamp;
  await db.transaction('rw', [db.categories, db.subcategories, db.ledgerCategories, db.budgets], async () => {
    const ledgerCategoryIds = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray())
      .filter(deletedThen)
      .map((lc) => lc.id);
    await db.budgets.where('ledgerCategoryId').anyOf(ledgerCategoryIds).filter(deletedThen).modify(back);
    await db.ledgerCategories.where('id').anyOf(ledgerCategoryIds).modify(back);
    await db.subcategories.where('categoryId').equals(categoryId).filter(deletedThen).modify(back);
    await db.categories.update(categoryId, back);
  });
}

async function liveSubcategories(db: TallyDatabase, categoryId: Id): Promise<Subcategory[]> {
  return (await db.subcategories.where('categoryId').equals(categoryId).toArray()).filter((s) => live(s) && !s.archived);
}

/**
 * Adds a subcategory at the end of a category's list. If a removed one has
 * the same name, it comes back instead, with its past expenses.
 */
export async function addSubcategory(db: TallyDatabase, categoryId: Id, name: string, now: Date): Promise<Subcategory> {
  return db.transaction('rw', db.subcategories, async () => {
    const shown = await liveSubcategories(db, categoryId);
    const problem = checkName(name, shown.map((s) => s.name));
    if (problem) throw new CategoryChangeError(problem);
    const clean = cleanName(name);
    const sortOrder = Math.max(-1, ...shown.map((s) => s.sortOrder)) + 1;
    const removed = (await db.subcategories.where('categoryId').equals(categoryId).toArray()).find(
      (s) => live(s) && s.archived && s.name.toLocaleLowerCase('en-GB') === clean.toLocaleLowerCase('en-GB'),
    );
    if (removed) {
      const back = { ...removed, name: clean, archived: false, sortOrder, updatedAt: now.toISOString() };
      await db.subcategories.put(back);
      return back;
    }
    const subcategory: Subcategory = { id: newId(), categoryId, name: clean, sortOrder, archived: false, ...syncFields(now) };
    await db.subcategories.add(subcategory);
    return subcategory;
  });
}

/** Renames a subcategory; past expenses show the new name too. */
export async function renameSubcategory(db: TallyDatabase, subcategoryId: Id, name: string, now: Date): Promise<void> {
  await db.transaction('rw', db.subcategories, async () => {
    const subcategory = await db.subcategories.get(subcategoryId);
    if (!subcategory || !live(subcategory)) throw new CategoryChangeError('not-found');
    const others = (await liveSubcategories(db, subcategory.categoryId)).filter((s) => s.id !== subcategoryId);
    const problem = checkName(name, others.map((s) => s.name));
    if (problem) throw new CategoryChangeError(problem);
    await db.subcategories.update(subcategoryId, { name: cleanName(name), updatedAt: now.toISOString() });
  });
}

/** What removing a subcategory changed, so Undo can put it back. */
export interface RemovedSubcategory {
  outcome: 'deleted' | 'archived';
  /** Payments that used it and now have no subcategory. */
  paymentIds: Id[];
}

/**
 * Removes a subcategory from the list. One that was never used is deleted;
 * one with expenses or recurring payments is kept out of sight, so past
 * expenses keep pointing at it (they show as No subcategory). Recurring
 * payments that still run stop using it: their next payments have no
 * subcategory.
 */
export async function removeSubcategory(
  db: TallyDatabase,
  subcategoryId: Id,
  today: IsoDate,
  now: Date,
): Promise<RemovedSubcategory> {
  const stamp = now.toISOString();
  return db.transaction('rw', [db.subcategories, db.expenses, db.recurring], async () => {
    const [expenses, recurring] = await Promise.all([db.expenses.toArray(), db.recurring.toArray()]);
    const running = recurring.filter(
      (r) => live(r) && r.subcategoryId === subcategoryId && recurringStatus(r, today) !== 'ended',
    );
    for (const r of running) await db.recurring.update(r.id, { subcategoryId: null, updatedAt: stamp });
    const paymentIds = running.map((r) => r.id);
    const used = [...expenses, ...recurring].some((row) => live(row) && row.subcategoryId === subcategoryId);
    if (used) {
      await db.subcategories.update(subcategoryId, { archived: true, updatedAt: stamp });
      return { outcome: 'archived', paymentIds };
    }
    await db.subcategories.update(subcategoryId, { deletedAt: stamp, updatedAt: stamp });
    return { outcome: 'deleted', paymentIds };
  });
}

/** Brings back a removed subcategory, deleted or not, for Undo, and the payments that used it. */
export async function restoreSubcategory(
  db: TallyDatabase,
  subcategoryId: Id,
  now: Date,
  paymentIds: readonly Id[] = [],
): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', [db.subcategories, db.recurring], async () => {
    await db.subcategories.update(subcategoryId, { archived: false, deletedAt: null, updatedAt: stamp });
    for (const id of paymentIds) await db.recurring.update(id, { subcategoryId, updatedAt: stamp });
  });
}

/** Puts a category's subcategories in the given order. */
export async function reorderSubcategories(db: TallyDatabase, orderedIds: readonly Id[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', db.subcategories, async () => {
    for (const [index, id] of orderedIds.entries()) await db.subcategories.update(id, { sortOrder: index, updatedAt: stamp });
  });
}

