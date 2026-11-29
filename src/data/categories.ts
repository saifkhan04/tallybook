import { periodKey } from '../domain/budget.ts';
import { checkName, cleanName, type NameProblem } from '../domain/category.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { Category, CategoryColour, Id, Ledger, Subcategory } from '../domain/model.ts';
import { recurringStatus } from '../domain/recurring.ts';
import { saveBudgets } from './budgets.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

/** A change that can't be made, with why. */
export class CategoryChangeError extends Error {
  readonly problem: NameProblem | 'recurring-running' | 'not-found';
  /** For 'recurring-running': how many recurring payments still run in the category. */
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
  /** The ledgers it isn't in yet, that it can be added to. */
  otherLedgers: Ledger[];
  subcategories: Subcategory[];
  /** Recurring payments in this category that haven't ended (paused ones count). */
  runningRecurring: number;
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
  for (const lc of ledgerCategories.filter(live)) {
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
async function countRunningRecurring(db: TallyDatabase, categoryId: Id, today: IsoDate): Promise<number> {
  const ledgerCategoryIds = new Set(
    (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).map((lc) => lc.id),
  );
  const recurring = await db.recurring.toArray();
  return recurring.filter(
    (r) => live(r) && ledgerCategoryIds.has(r.ledgerCategoryId) && recurringStatus(r, today) !== 'ended',
  ).length;
}

export async function getCategoryEditView(
  db: TallyDatabase,
  categoryId: Id,
  today: IsoDate,
): Promise<CategoryEditView | undefined> {
  const category = await db.categories.get(categoryId);
  if (!category || !live(category)) return undefined;
  const [subcategories, ledgers, allLedgers, runningRecurring] = await Promise.all([
    db.subcategories.where('categoryId').equals(categoryId).toArray(),
    ledgersByCategory(db),
    db.ledgers.orderBy('sortOrder').toArray(),
    countRunningRecurring(db, categoryId, today),
  ]);
  const shown = subcategories.filter((s) => live(s) && !s.archived).sort(bySortOrder);
  const inLedgers = ledgers.get(categoryId) ?? [];
  return {
    category,
    ledgers: inLedgers,
    otherLedgers: allLedgers.filter((l) => live(l) && !l.archived && !inLedgers.some((i) => i.id === l.id)),
    subcategoryCount: shown.length,
    subcategories: shown,
    runningRecurring,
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
  return db.transaction('rw', db.categories, db.ledgerCategories, async () => {
    const problem = checkName(fields.name, await otherCategoryNames(db, null));
    if (problem) throw new CategoryChangeError(problem);
    const all = await db.categories.toArray();
    const category: Category = {
      id: newId(),
      name: cleanName(fields.name),
      icon: fields.icon,
      colour: fields.colour,
      recurring: null,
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
 * Puts a category at the end of a ledger's categories. Nothing happens if
 * it's already there. Its budget in that ledger starts at none.
 */
export async function addCategoryToLedger(db: TallyDatabase, categoryId: Id, ledgerId: Id, now: Date): Promise<void> {
  await db.transaction('rw', db.ledgerCategories, async () => {
    const inLedger = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).filter(live);
    if (inLedger.some((lc) => lc.categoryId === categoryId)) return;
    await db.ledgerCategories.add({
      id: newId(),
      ledgerId,
      categoryId,
      sortOrder: Math.max(-1, ...inLedger.map((lc) => lc.sortOrder)) + 1,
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

/**
 * Archives a category: it leaves quick add and every ledger's tiles, and its
 * budget is 0 from this month (or year) on, so earlier periods keep theirs.
 * Refused while it has recurring payments that haven't ended.
 */
export async function archiveCategory(db: TallyDatabase, categoryId: Id, today: IsoDate, now: Date): Promise<void> {
  await db.transaction('rw', [db.categories, db.ledgerCategories, db.ledgers, db.recurring, db.budgets], async () => {
    const running = await countRunningRecurring(db, categoryId, today);
    if (running > 0) throw new CategoryChangeError('recurring-running', running);
    const ledgerCategories = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).filter(live);
    for (const lc of ledgerCategories) {
      const ledger = await db.ledgers.get(lc.ledgerId);
      if (!ledger) continue;
      await saveBudgets(db, new Map([[lc.id, 0]]), periodKey(ledger.period, today), now);
    }
    await db.categories.update(categoryId, { archived: true, updatedAt: now.toISOString() });
  });
}

/**
 * Brings back an archived category. A budget set to 0 by archiving (its
 * latest budget) is removed, so the budget before archiving applies again.
 */
export async function restoreCategory(db: TallyDatabase, categoryId: Id, now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', [db.categories, db.ledgerCategories, db.budgets], async () => {
    const ids = (await db.ledgerCategories.where('categoryId').equals(categoryId).toArray()).map((lc) => lc.id);
    const budgets = (await db.budgets.where('ledgerCategoryId').anyOf(ids).toArray()).filter(live);
    for (const id of ids) {
      const latest = budgets
        .filter((b) => b.ledgerCategoryId === id)
        .sort((a, b) => b.startsFrom.localeCompare(a.startsFrom))[0];
      if (latest && latest.amount === 0) await db.budgets.update(latest.id, { deletedAt: stamp, updatedAt: stamp });
    }
    await db.categories.update(categoryId, { archived: false, updatedAt: stamp });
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

/** Removes a subcategory from the list; its expenses stay, and show as No subcategory. */
export async function removeSubcategory(db: TallyDatabase, subcategoryId: Id, now: Date): Promise<void> {
  await db.subcategories.update(subcategoryId, { archived: true, updatedAt: now.toISOString() });
}

/** Brings back a removed subcategory, for Undo. */
export async function restoreSubcategory(db: TallyDatabase, subcategoryId: Id, now: Date): Promise<void> {
  await db.subcategories.update(subcategoryId, { archived: false, updatedAt: now.toISOString() });
}

/** Puts a category's subcategories in the given order. */
export async function reorderSubcategories(db: TallyDatabase, orderedIds: readonly Id[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', db.subcategories, async () => {
    for (const [index, id] of orderedIds.entries()) await db.subcategories.update(id, { sortOrder: index, updatedAt: stamp });
  });
}

/** The categories of one ledger, in that ledger's order; `ledger` is null for categories in no ledger. */
export interface CategoryGroup {
  ledger: Ledger | null;
  items: CategoryListItem[];
}

/**
 * The shared list grouped by ledger, for finding a category quickly. A
 * category in two ledgers shows in both. Archived categories come apart.
 */
export async function listCategoryGroups(
  db: TallyDatabase,
): Promise<{ groups: CategoryGroup[]; archived: CategoryListItem[] }> {
  const [items, ledgers, ledgerCategories] = await Promise.all([
    listCategories(db),
    db.ledgers.orderBy('sortOrder').toArray(),
    db.ledgerCategories.toArray(),
  ]);
  const active = items.filter((i) => !i.category.archived);
  const byId = new Map(active.map((i) => [i.category.id, i]));
  const groups: CategoryGroup[] = ledgers
    .filter((l) => live(l) && !l.archived)
    .map((ledger) => ({
      ledger,
      items: ledgerCategories
        .filter((lc) => live(lc) && lc.ledgerId === ledger.id)
        .sort(bySortOrder)
        .flatMap((lc) => byId.get(lc.categoryId) ?? []),
    }))
    .filter((g) => g.items.length > 0);
  const unplaced = active.filter((i) => i.ledgers.length === 0);
  if (unplaced.length > 0) groups.push({ ledger: null, items: unplaced });
  return { groups, archived: items.filter((i) => i.category.archived) };
}
