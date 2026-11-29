import type { IsoDate } from '../domain/dates.ts';
import type { TallyDatabase } from './db.ts';
import { live } from './rows.ts';

/** What Erase all data removes, as the confirmation lists it. */
export interface EraseSummary {
  /** Ledgers, archived ones included. */
  ledgers: number;
  categories: number;
  expenses: number;
  firstExpense: IsoDate | null;
  lastExpense: IsoDate | null;
  recurring: number;
}

export async function getEraseSummary(db: TallyDatabase): Promise<EraseSummary> {
  const [ledgers, categories, expenses, recurring] = await Promise.all([
    db.ledgers.toArray(),
    db.categories.toArray(),
    db.expenses.orderBy('date').toArray(),
    db.recurring.toArray(),
  ]);
  const liveExpenses = expenses.filter(live);
  return {
    ledgers: ledgers.filter(live).length,
    categories: categories.filter(live).length,
    expenses: liveExpenses.length,
    firstExpense: liveExpenses[0]?.date ?? null,
    lastExpense: liveExpenses.at(-1)?.date ?? null,
    recurring: recurring.filter(live).length,
  };
}

/**
 * Removes every row from every table on this device, all at once: if anything
 * fails, nothing changes. The database itself stays, at the same schema version.
 */
export async function eraseAllData(db: TallyDatabase): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
}

/** Whether any ledger exists (archived ones too). With none, the app shows Welcome. */
export async function hasLedgers(db: TallyDatabase): Promise<boolean> {
  return (await db.ledgers.filter(live).count()) > 0;
}
