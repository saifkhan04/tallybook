import type { TallyDatabase } from './db.ts';
import { addMissingStarterLedgers } from './starter.ts';

/**
 * Saves the starter category list and the four starter ledgers (Everyday,
 * Giving, Shopping, Travel), for Welcome's Use starter ledgers. Does nothing if
 * any ledger already exists, so a second tap adds nothing.
 */
export async function seedIfEmpty(db: TallyDatabase, now: Date): Promise<void> {
  await db.transaction('rw', [db.categories, db.subcategories, db.ledgers, db.ledgerCategories], async () => {
    if ((await db.ledgers.count()) > 0) return;
    await addMissingStarterLedgers(db, now);
  });
}
