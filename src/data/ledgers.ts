import type { Category, Id, Ledger, LedgerCategory, Subcategory } from '../domain/model.ts';
import type { TallyDatabase } from './db.ts';
import { live } from './rows.ts';

/** A category as it appears in one ledger, with its subcategories. */
export interface LedgerCategoryView {
  ledgerCategory: LedgerCategory;
  category: Category;
  subcategories: Subcategory[];
}

export interface LedgerView {
  ledger: Ledger;
  categories: LedgerCategoryView[];
}

/**
 * All ledgers that aren't deleted, in display order. Archived ones are left
 * out unless `includeArchived` is set, for screens that show history.
 */
export async function listLedgers(db: TallyDatabase, options: { includeArchived?: boolean } = {}): Promise<Ledger[]> {
  const ledgers = await db.ledgers.orderBy('sortOrder').toArray();
  return ledgers.filter((l) => live(l) && (!l.archived || options.includeArchived));
}

/** The ledgers with at least one bill or subscription category, where a recurring payment can go. */
export async function listLedgersWithRepeating(db: TallyDatabase): Promise<Ledger[]> {
  const [ledgers, ledgerCategories, categories] = await Promise.all([
    listLedgers(db),
    db.ledgerCategories.toArray(),
    db.categories.toArray(),
  ]);
  const repeating = new Set(categories.filter((c) => live(c) && !c.archived && c.recurring !== null).map((c) => c.id));
  const withRepeating = new Set(
    ledgerCategories.filter((lc) => live(lc) && !lc.archived && repeating.has(lc.categoryId)).map((lc) => lc.ledgerId),
  );
  return ledgers.filter((l) => withRepeating.has(l.id));
}

/**
 * A ledger with its categories and their subcategories, or undefined if it
 * doesn't exist. Archived categories, and ones taken out of the ledger, are
 * left out unless `includeArchived` is set, for screens that show past
 * periods, where they can still have spending.
 */
export async function getLedgerView(
  db: TallyDatabase,
  ledgerId: Id,
  options: { includeArchived?: boolean } = {},
): Promise<LedgerView | undefined> {
  const ledger = await db.ledgers.get(ledgerId);
  if (!ledger || !live(ledger)) return undefined;

  const ledgerCategories = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray())
    .filter((lc) => live(lc) && (!lc.archived || options.includeArchived))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const categoryIds = ledgerCategories.map((lc) => lc.categoryId);
  const categories = new Map((await db.categories.bulkGet(categoryIds)).flatMap((c) => (c ? [[c.id, c]] : [])));
  const subcategories = (await db.subcategories.where('categoryId').anyOf(categoryIds).toArray())
    .filter((s) => live(s) && !s.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    ledger,
    categories: ledgerCategories.flatMap((ledgerCategory) => {
      const category = categories.get(ledgerCategory.categoryId);
      if (!category || !live(category) || (category.archived && !options.includeArchived)) return [];
      return [{ ledgerCategory, category, subcategories: subcategories.filter((s) => s.categoryId === category.id) }];
    }),
  };
}

/** One category in a ledger, with the ledger and the category's subcategories, or undefined if it's gone. */
export interface LedgerCategoryDetail extends LedgerCategoryView {
  ledger: Ledger;
}

export async function getLedgerCategory(db: TallyDatabase, ledgerCategoryId: Id): Promise<LedgerCategoryDetail | undefined> {
  const ledgerCategory = await db.ledgerCategories.get(ledgerCategoryId);
  if (!ledgerCategory || !live(ledgerCategory)) return undefined;
  const [ledger, category] = await Promise.all([
    db.ledgers.get(ledgerCategory.ledgerId),
    db.categories.get(ledgerCategory.categoryId),
  ]);
  if (!ledger || !live(ledger) || !category || !live(category)) return undefined;
  const subcategories = (await db.subcategories.where('categoryId').equals(category.id).toArray())
    .filter((s) => live(s) && !s.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return { ledger, ledgerCategory, category, subcategories };
}
