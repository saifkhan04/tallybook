import { Dexie, type EntityTable } from 'dexie';
import type { Category, Expense, Ledger, LedgerCategory, Subcategory } from '../domain/model.ts';

/** The local database. Each version below is a schema; never edit a shipped one, add a new version. */
export class TallyDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>;
  subcategories!: EntityTable<Subcategory, 'id'>;
  ledgers!: EntityTable<Ledger, 'id'>;
  ledgerCategories!: EntityTable<LedgerCategory, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;

  constructor(name = 'tally') {
    super(name);
    this.version(1).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], updatedAt',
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
