/**
 * Schema version 9: bills and subscriptions belong to payments, not categories.
 *
 * - Each recurring payment gets its own name: its note, else its
 *   subcategory's name (each was a subcategory such as Netflix), else its
 *   category's. The note and subcategoryId go; expenses keep their own subcategory.
 * - Categories lose their `recurring` type.
 * - The starter category Bills is renamed Utilities. Subscriptions keeps its
 *   name. Only live categories still named exactly Bills are renamed, and only
 *   when no other category has the new name already.
 * - Subscriptions subcategories are archived so older expenses keep their names.
 *
 * Shared by the database upgrade and older backups, so both end up the same.
 * Never change it once version 9 has shipped.
 */

type Row = Record<string, unknown>;

export const RENAMED_IN_V9: Readonly<Record<string, string>> = {
  Bills: 'Utilities',
};

export interface RowsBeforeV9 {
  categories: Row[];
  subcategories: Row[];
  ledgerCategories: Row[];
  recurring: Row[];
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const lower = (value: string) => value.toLocaleLowerCase('en-GB');

/** Upgrades the rows in place. Returns the categories and payments it changed. */
export function upgradeRowsToV9(rows: RowsBeforeV9): { categories: Row[]; recurring: Row[]; subcategories: Row[] } {
  const categoryById = new Map(rows.categories.map((c) => [c['id'], c]));
  const subById = new Map(rows.subcategories.map((s) => [s['id'], s]));
  const lcById = new Map(rows.ledgerCategories.map((lc) => [lc['id'], lc]));

  // Names first, from the category names as they were.
  for (const payment of rows.recurring) {
    const lc = lcById.get(payment['ledgerCategoryId']);
    const category = lc ? categoryById.get(lc['categoryId']) : undefined;
    const sub = payment['subcategoryId'] ? subById.get(payment['subcategoryId']) : undefined;
    payment['name'] = text(payment['note']) || text(sub?.['name']) || text(category?.['name']) || 'Payment';
    delete payment['note'];
    delete payment['subcategoryId'];
  }

  // Rows from very old versions may have no deletedAt at all: they're live too.
  const isLive = (row: Row) => !row['deletedAt'];
  const archivedSubcategories = rows.subcategories.filter((sub) => {
    const category = categoryById.get(sub['categoryId']);
    return category && isLive(category) && text(category['name']) === 'Subscriptions' && isLive(sub) && !sub['archived'];
  });
  for (const sub of archivedSubcategories) sub['archived'] = true;

  const taken = new Set(rows.categories.filter(isLive).map((c) => lower(text(c['name']))));
  for (const category of rows.categories) {
    delete category['recurring'];
    const renamed = RENAMED_IN_V9[text(category['name'])];
    if (!renamed || !isLive(category) || taken.has(lower(renamed))) continue;
    taken.add(lower(renamed));
    category['name'] = renamed;
  }
  return { categories: rows.categories, recurring: rows.recurring, subcategories: archivedSubcategories };
}
