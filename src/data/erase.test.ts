// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveBudgets } from './budgets.ts';
import { TallyDatabase } from './db.ts';
import { eraseAllData, getEraseSummary, hasLedgers } from './erase.ts';
import { addExpense, deleteExpense } from './expenses.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { seedIfEmpty } from './seed.ts';

const now = new Date('2026-11-28T09:30:00Z');
let db: TallyDatabase;

beforeEach(() => {
  db = new TallyDatabase(`test-${newId()}`);
});

afterEach(async () => {
  await db.delete();
});

describe('erase all data', () => {
  it('summarises what would go, leaving out deleted rows', async () => {
    await seedIfEmpty(db, now);
    const [everyday] = await listLedgers(db);
    const view = (await getLedgerView(db, everyday!.id))!;
    const lc = view.categories[0]!.ledgerCategory.id;
    await addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 450, date: '2026-03-02', note: null }, now);
    const last = await addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 900, date: '2026-11-20', note: null }, now);
    const gone = await addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 100, date: '2025-01-01', note: null }, now);
    await deleteExpense(db, gone.id, now);

    const summary = await getEraseSummary(db);
    expect(summary).toMatchObject({ ledgers: 4, expenses: 2, firstExpense: '2026-03-02', lastExpense: last.date, recurring: 0 });
    expect(summary.categories).toBeGreaterThan(10);
  });

  it('removes every row from every table, deleted ones too, and leaves no ledgers', async () => {
    await seedIfEmpty(db, now);
    const [everyday] = await listLedgers(db);
    const view = (await getLedgerView(db, everyday!.id))!;
    const lc = view.categories[0]!.ledgerCategory.id;
    await addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 450, date: '2026-03-02', note: null }, now);
    await saveBudgets(db, new Map([[lc, 20000]]), '2026-11', now);
    expect(await hasLedgers(db)).toBe(true);

    await eraseAllData(db);

    for (const table of db.tables) expect(await table.count()).toBe(0);
    expect(await hasLedgers(db)).toBe(false);
    expect(db.verno).toBeGreaterThan(0);
  });

  it('starts empty, so Welcome shows, and the starter ledgers are added only once', async () => {
    expect(await hasLedgers(db)).toBe(false);
    await seedIfEmpty(db, now);
    await seedIfEmpty(db, now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Everyday', 'Giving', 'Shopping', 'Travel']);
  });
});
