// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ledgerBudget } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets } from './budgets.ts';
import { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { seedIfEmpty } from './seed.ts';

const now = new Date('2026-11-28T09:30:00Z');
let db: TallyDatabase;

beforeEach(async () => {
  db = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(db, now);
});

afterEach(async () => {
  await db.delete();
});

describe('budgets', () => {
  it('saves budgets from a month and keeps earlier months as they were', async () => {
    const [everyday, life] = await listLedgers(db);
    const view = (await getLedgerView(db, everyday!.id))!;
    const ids = view.categories.map((c) => c.ledgerCategory.id);
    const [bills, subscriptions, dining] = ids as [string, string, string];

    await saveBudgets(db, new Map([[bills, 120000], [dining, 20000]]), '2026-01', now);
    await saveBudgets(db, new Map([[bills, 120000], [subscriptions, 7000], [dining, 25000]]), '2026-11', now);

    const budgets = await listLedgerBudgets(db, everyday!.id);
    expect(budgets).toHaveLength(4);
    expect(ledgerBudget(budgets, ids, '2026-06').total).toBe(140000);
    expect(ledgerBudget(budgets, ids, '2026-11').total).toBe(152000);
    // Another ledger's budgets are kept apart.
    expect(await listLedgerBudgets(db, life!.id)).toEqual([]);
  });

  it('marks replaced plans as deleted so the change can sync', async () => {
    const [everyday] = await listLedgers(db);
    const view = (await getLedgerView(db, everyday!.id))!;
    const dining = view.categories[2]!.ledgerCategory.id;
    await saveBudgets(db, new Map([[dining, 30000]]), '2026-12', now);
    await saveBudgets(db, new Map([[dining, 25000]]), '2026-11', now);

    expect((await listLedgerBudgets(db, everyday!.id)).map((b) => [b.startsFrom, b.amount])).toEqual([['2026-11', 25000]]);
    expect(await db.budgets.count()).toBe(2);
  });

  it('refuses amounts that are not whole pence', async () => {
    await expect(saveBudgets(db, new Map([['x', 12.5]]), '2026-11', now)).rejects.toThrow(/whole pence/);
  });
});
