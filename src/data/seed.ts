import type { Category, Ledger, LedgerCategory, Subcategory, SyncFields } from '../domain/model.ts';
import { findLedgerTemplate, STARTER_CATEGORIES } from '../domain/templates.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';

export const syncFields = (now: Date): SyncFields => ({
  ownerId: null,
  updatedAt: now.toISOString(),
  deletedAt: null,
});

/**
 * On first run, saves the starter category list and an Everyday ledger.
 * Does nothing if any ledger already exists. The first-run welcome screen
 * (start fresh or import) replaces this later.
 */
export async function seedIfEmpty(db: TallyDatabase, now: Date): Promise<void> {
  await db.transaction('rw', [db.categories, db.subcategories, db.ledgers, db.ledgerCategories], async () => {
    if ((await db.ledgers.count()) > 0) return;

    const sync = syncFields(now);
    const categories: Category[] = [];
    const subcategories: Subcategory[] = [];
    STARTER_CATEGORIES.forEach((template, index) => {
      const category: Category = {
        id: newId(),
        name: template.name,
        icon: template.icon,
        colour: template.colour,
        sortOrder: index,
        archived: false,
        recurring: template.recurring ?? null,
        ...sync,
      };
      categories.push(category);
      template.subcategories.forEach((name, subIndex) => {
        subcategories.push({ id: newId(), categoryId: category.id, name, sortOrder: subIndex, archived: false, ...sync });
      });
    });

    const template = findLedgerTemplate('everyday');
    if (!template) throw new Error('Missing Everyday template');
    const ledger: Ledger = {
      id: newId(),
      name: template.name,
      icon: template.icon,
      period: template.period,
      currency: 'GBP',
      sortOrder: 0,
      archived: false,
      ...sync,
    };
    const byName = new Map(categories.map((c) => [c.name, c]));
    const ledgerCategories: LedgerCategory[] = template.categories.map((name, index) => {
      const category = byName.get(name);
      if (!category) throw new Error(`Template uses unknown category ${name}`);
      return { id: newId(), ledgerId: ledger.id, categoryId: category.id, sortOrder: index, ...sync };
    });

    await db.categories.bulkAdd(categories);
    await db.subcategories.bulkAdd(subcategories);
    await db.ledgers.add(ledger);
    await db.ledgerCategories.bulkAdd(ledgerCategories);
  });
}
