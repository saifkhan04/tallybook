import type { Category, Ledger, LedgerCategory, Subcategory } from '../domain/model.ts';
import { LEDGER_TEMPLATES, STARTER_CATEGORIES } from '../domain/templates.ts';
import { RENAMED_IN_V9 } from '../domain/paymentsV9.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

/** The part of a Dexie table used here, so the database and a schema upgrade's tables both fit. */
interface RowTable<T> {
  toArray(): Promise<T[]>;
  bulkAdd(rows: T[]): Promise<unknown>;
}

/** The tables the starter ledgers are written to. */
export interface StarterTables {
  categories: RowTable<Category>;
  subcategories: RowTable<Subcategory>;
  ledgers: RowTable<Ledger>;
  ledgerCategories: RowTable<LedgerCategory>;
}

/** Today's starter names as they were before schema v9. */
const NAMES_BEFORE_V9: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(RENAMED_IN_V9).map(([before, after]) => [after, before]),
);

const nextSortOrder = (rows: { sortOrder: number }[]) => Math.max(-1, ...rows.map((r) => r.sortOrder)) + 1;

/**
 * Adds every starter category and ledger template that isn't saved yet, matched
 * by name. Categories that already exist are reused, so a category shared by two
 * templates (Subscriptions, Transport) is one category placed in both ledgers.
 * Nothing that already exists is changed.
 */
export async function addMissingStarterLedgers(
  tables: StarterTables,
  now: Date,
  options: { namesBeforeV9?: boolean } = {},
): Promise<void> {
  // Schema upgrades before v9 used the names of the time (Bills, Subscriptions), which v9 then renames.
  const nameOf = (name: string) => (options.namesBeforeV9 ? (NAMES_BEFORE_V9[name] ?? name) : name);
  const sync = syncFields(now);

  const savedCategories = (await tables.categories.toArray()).filter(live);
  const byName = new Map(savedCategories.map((c) => [c.name, c]));
  let categoryOrder = nextSortOrder(savedCategories);
  const newCategories: Category[] = [];
  const newSubcategories: Subcategory[] = [];
  for (const starter of STARTER_CATEGORIES) {
    const template = { ...starter, name: nameOf(starter.name) };
    if (byName.has(template.name)) continue;
    const category: Category = {
      id: newId(),
      name: template.name,
      icon: template.icon,
      colour: template.colour,
      sortOrder: categoryOrder++,
      archived: false,
      ...sync,
    };
    byName.set(category.name, category);
    newCategories.push(category);
    template.subcategories.forEach((name, index) => {
      newSubcategories.push({ id: newId(), categoryId: category.id, name, sortOrder: index, archived: false, ...sync });
    });
  }

  const savedLedgers = (await tables.ledgers.toArray()).filter(live);
  const ledgerNames = new Set(savedLedgers.map((l) => l.name));
  let ledgerOrder = nextSortOrder(savedLedgers);
  const newLedgers: Ledger[] = [];
  const newLedgerCategories: LedgerCategory[] = [];
  for (const template of LEDGER_TEMPLATES) {
    if (ledgerNames.has(template.name)) continue;
    const ledger: Ledger = {
      id: newId(),
      name: template.name,
      icon: template.icon,
      colour: template.colour,
      period: template.period,
      currency: 'GBP',
      sortOrder: ledgerOrder++,
      archived: false,
      hidden: false,
      ...sync,
    };
    newLedgers.push(ledger);
    template.categories.forEach((name, index) => {
      const category = byName.get(nameOf(name));
      if (!category) throw new Error(`Template uses unknown category ${name}`);
      newLedgerCategories.push({
        id: newId(),
        ledgerId: ledger.id,
        categoryId: category.id,
        sortOrder: index,
        archived: false,
        ...sync,
      });
    });
  }

  await tables.categories.bulkAdd(newCategories);
  await tables.subcategories.bulkAdd(newSubcategories);
  await tables.ledgers.bulkAdd(newLedgers);
  await tables.ledgerCategories.bulkAdd(newLedgerCategories);
}
