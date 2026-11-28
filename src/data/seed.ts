import type { TallyDatabase } from './db.ts';
import { addMissingStarterLedgers } from './starter.ts';

/**
 * On first run, saves the starter category list and the four starter ledgers
 * (Everyday, Life, Shopping, Travel). Does nothing if any ledger already
 * exists. The first-run welcome screen (start fresh or import) replaces this later.
 */
export async function seedIfEmpty(db: TallyDatabase, now: Date): Promise<void> {
  await db.transaction('rw', [db.categories, db.subcategories, db.ledgers, db.ledgerCategories], async () => {
    if ((await db.ledgers.count()) > 0) return;
    await addMissingStarterLedgers(db, now);
  });
}
