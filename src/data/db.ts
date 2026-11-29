import { Dexie, type EntityTable } from 'dexie';
import type { Category, Expense, Id, Ledger, LedgerCategory, Subcategory } from '../domain/model.ts';
import type { Budget, LedgerBudget } from '../domain/budget.ts';
import type { Recurring } from '../domain/recurring.ts';
import { lifePaletteV8 } from '../domain/categoryPalette.ts';
import { upgradeRowsToV9 } from '../domain/paymentsV9.ts';
import { upgradeRowsToV10 } from '../domain/paymentsV10.ts';
import { LEDGER_TEMPLATES } from '../domain/templates.ts';
import { addMissingStarterLedgers } from './starter.ts';

/** The local database. Each version below is a schema; never edit a shipped one, add a new version. */
export class TallyDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>;
  subcategories!: EntityTable<Subcategory, 'id'>;
  ledgers!: EntityTable<Ledger, 'id'>;
  ledgerCategories!: EntityTable<LedgerCategory, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  recurring!: EntityTable<Recurring, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  ledgerBudgets!: EntityTable<LedgerBudget, 'id'>;

  constructor(name = 'tally') {
    super(name);
    this.version(1).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], updatedAt',
    });
    // v2: recurring payments, and an index to find the expenses each one added.
    this.version(2).stores({
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
      recurring: 'id, ledgerCategoryId, updatedAt',
    });
    // v3: categories gain their repeat rule; the starter Bills and Subscriptions get theirs.
    this.version(3).upgrade((tx) =>
      tx
        .table<Category>('categories')
        .toCollection()
        // The field was removed in v9 (payments carry their own type), so it's untyped here.
        .modify((category: Category & { recurring?: string | null }) => {
          category.recurring = category.name === 'Subscriptions' ? 'subscription' : category.name === 'Bills' ? 'bill' : null;
        }),
    );
    // v4: ledgers gain a colour, and devices that only had Everyday get Life,
    // Shopping and Travel from their templates. Existing rows are kept.
    this.version(4).upgrade(async (tx) => {
      const ledgers = tx.table<Ledger, Id>('ledgers');
      await ledgers.toCollection().modify((ledger) => {
        const template = LEDGER_TEMPLATES.find((t) => t.name === ledger.name);
        ledger.colour = template?.colour ?? 'indigo';
        if (template && ledger.name === 'Everyday') ledger.icon = template.icon;
      });
      await addMissingStarterLedgers(
        {
          categories: tx.table<Category, Id>('categories'),
          subcategories: tx.table<Subcategory, Id>('subcategories'),
          ledgers,
          ledgerCategories: tx.table<LedgerCategory, Id>('ledgerCategories'),
        },
        new Date(),
        { namesBeforeV9: true },
      );
    });
    // v5: budgets per ledger category, each from a month (or year) onwards.
    this.version(5).stores({
      budgets: 'id, ledgerCategoryId, updatedAt',
    });
    // v6: a category can be taken out of a ledger while keeping its history.
    this.version(6).upgrade((tx) =>
      tx
        .table<LedgerCategory>('ledgerCategories')
        .toCollection()
        .modify((lc) => {
          lc.archived = false;
        }),
    );
    // v7: ledgers can sit under More ledgers; existing ones start shown.
    this.version(7).upgrade((tx) =>
      tx
        .table<Ledger>('ledgers')
        .toCollection()
        .modify((ledger) => {
          ledger.hidden = false;
        }),
    );
    // v8: distinguish the original Life colours, preserving changed names, icons and colours.
    this.version(8).upgrade((tx) =>
      tx.table<Category>('categories').toCollection().modify((category) => {
        const colour = lifePaletteV8(category);
        if (colour) category.colour = colour;
      }),
    );
    // v9: bills and subscriptions belong to payments: each payment gets a name,
    // categories lose their type, Bills becomes Utilities, and Subscriptions subcategories are archived.
    this.version(9).upgrade(async (tx) => {
      const [categories, subcategories, ledgerCategories, recurring] = await Promise.all(
        ['categories', 'subcategories', 'ledgerCategories', 'recurring'].map((name) => tx.table(name).toArray()),
      );
      const changed = upgradeRowsToV9({ categories, subcategories, ledgerCategories, recurring } as Parameters<
        typeof upgradeRowsToV9
      >[0]);
      await tx.table('categories').bulkPut(changed.categories);
      await tx.table('recurring').bulkPut(changed.recurring);
      await tx.table('subcategories').bulkPut(changed.subcategories);
    });
    // v10: Subscriptions becomes a built-in category, and payments get an optional note again.
    this.version(10).upgrade(async (tx) => {
      const [categories, recurring, expenses] = await Promise.all(
        ['categories', 'recurring', 'expenses'].map((name) => tx.table(name).toArray()),
      );
      const changed = upgradeRowsToV10({ categories, recurring, expenses } as Parameters<typeof upgradeRowsToV10>[0]);
      await tx.table('categories').bulkPut(changed.categories);
      await tx.table('recurring').bulkPut(changed.recurring);
      await tx.table('expenses').bulkPut(changed.expenses);
    });
    // v11: each ledger gets its own total budget, separate from its categories'.
    // Totals start empty: they're set in the budget sheet.
    this.version(11).stores({
      ledgerBudgets: 'id, ledgerId, updatedAt',
    });
  }
}

let shared: TallyDatabase | undefined;

/** The app's database, opened on first use. */
export function getDatabase(): TallyDatabase {
  shared ??= new TallyDatabase();
  return shared;
}

/** Asks the browser not to clear the database when storage runs low. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
