// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { budgetInForce } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets } from './budgets.ts';
import { addCategoryToLedger, createCategory } from './categories.ts';
import { TallyDatabase } from './db.ts';
import { addExpense } from './expenses.ts';
import { newId } from './ids.ts';
import {
  archiveLedger,
  deleteLedger,
  getLedgerEditView,
  LedgerChangeError,
  listLedgerItems,
  removeCategoryFromLedger,
  reorderLedgerCategories,
  reorderLedgers,
  restoreCategoryToLedger,
  restoreLedger,
  undoDeleteLedger,
  updateLedger,
} from './ledgerSettings.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { addRecurring, setRecurringEndDate } from './recurring.ts';
import { seedIfEmpty } from './seed.ts';

const now = new Date('2026-11-28T09:30:00Z');
const today = '2026-11-28';
let db: TallyDatabase;

beforeEach(async () => {
  db = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(db, now);
});

afterEach(async () => {
  await db.delete();
});

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LedgerChangeError) return { problem: error.problem, count: error.count };
    throw error;
  }
  return null;
};

async function ledger(name: string) {
  return (await listLedgers(db)).find((l) => l.name === name)!;
}

async function inLedger(ledgerName: string, categoryName: string) {
  const view = (await getLedgerView(db, (await ledger(ledgerName)).id))!;
  return view.categories.find((c) => c.category.name === categoryName)!;
}

describe('ledgers list and details', () => {
  it('lists ledgers with their categories and current budget, and reorders them', async () => {
    const dining = await inLedger('Everyday', 'Dining');
    await saveBudgets(db, new Map([[dining.ledgerCategory.id, 20000]]), '2026-11', now);
    const items = await listLedgerItems(db, today);
    expect(items.map((i) => [i.ledger.name, i.categoryCount, i.budget])).toEqual([
      ['Everyday', 7, 20000],
      ['Life', 4, 0],
      ['Shopping', 5, 0],
      ['Travel', 7, 0],
    ]);
    await reorderLedgers(db, items.map((i) => i.ledger.id).reverse(), now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Travel', 'Shopping', 'Life', 'Everyday']);
  });

  it('renames a ledger, and changes its period only while it has no spending or budgets', async () => {
    const life = await ledger('Life');
    await updateLedger(db, life.id, { name: 'Life stuff', icon: 'gift', colour: 'rose', period: 'month' }, now);
    expect(await db.ledgers.get(life.id)).toMatchObject({ name: 'Life stuff', icon: 'gift', colour: 'rose', period: 'month' });
    expect(await refusal(updateLedger(db, life.id, { name: 'everyday' }, now))).toMatchObject({ problem: 'name-taken' });

    const dining = await inLedger('Everyday', 'Dining');
    await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: null, amount: 500, date: today, note: null }, now);
    expect((await getLedgerEditView(db, dining.ledgerCategory.ledgerId))!.periodFixed).toBe(true);
    expect(await refusal(updateLedger(db, dining.ledgerCategory.ledgerId, { period: 'year' }, now))).toMatchObject({
      problem: 'period-fixed',
    });
  });

  it('reorders a ledger’s categories and offers the shared ones it doesn’t have', async () => {
    const life = await ledger('Life');
    const view = (await getLedgerEditView(db, life.id))!;
    expect(view.categories.map((c) => c.category.name)).toEqual(['Gifts', 'Self care', 'Charity', 'Subscriptions']);
    expect(view.otherCategories.map((c) => c.name)).toContain('Dining');
    expect(view.otherCategories.map((c) => c.name)).not.toContain('Gifts');
    await reorderLedgerCategories(db, [...view.categories].reverse().map((c) => c.ledgerCategory.id), now);
    expect((await getLedgerEditView(db, life.id))!.categories.map((c) => c.category.name)).toEqual([
      'Subscriptions',
      'Charity',
      'Self care',
      'Gifts',
    ]);
  });
});

describe('taking a category out of a ledger', () => {
  it('deletes one never used there, and keeps one with spending for its history', async () => {
    const charity = await inLedger('Life', 'Charity');
    const charityOut = await removeCategoryFromLedger(db, charity.ledgerCategory.id, today, now);
    expect(charityOut.outcome).toBe('deleted');

    const gifts = await inLedger('Life', 'Gifts');
    await saveBudgets(db, new Map([[gifts.ledgerCategory.id, 150000]]), '2026', now);
    await addExpense(db, { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 2500, date: '2026-05-01', note: null }, now);
    const giftsOut = await removeCategoryFromLedger(db, gifts.ledgerCategory.id, today, now);
    expect(giftsOut.outcome).toBe('archived');

    const lifeId = gifts.ledgerCategory.ledgerId;
    expect((await getLedgerView(db, lifeId))!.categories.map((c) => c.category.name)).toEqual(['Self care', 'Subscriptions']);
    expect((await getLedgerView(db, lifeId, { includeArchived: true }))!.categories.map((c) => c.category.name)).toContain('Gifts');
    // This year's budget is 0 now; Undo brings it back.
    expect(budgetInForce(await listLedgerBudgets(db, lifeId), gifts.ledgerCategory.id, '2026')).toBe(0);
    await restoreCategoryToLedger(db, gifts.ledgerCategory.id, giftsOut.snapshots, now);
    expect(budgetInForce(await listLedgerBudgets(db, lifeId), gifts.ledgerCategory.id, '2026')).toBe(150000);
    await restoreCategoryToLedger(db, charity.ledgerCategory.id, charityOut.snapshots, now);
    expect((await getLedgerView(db, lifeId))!.categories).toHaveLength(4);
  });

  it('adding it back later restores the same place, with its history', async () => {
    const gifts = await inLedger('Life', 'Gifts');
    await addExpense(db, { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 2500, date: '2026-05-01', note: null }, now);
    await removeCategoryFromLedger(db, gifts.ledgerCategory.id, today, now);
    await addCategoryToLedger(db, gifts.category.id, gifts.ledgerCategory.ledgerId, now);
    const back = await inLedger('Life', 'Gifts');
    expect(back.ledgerCategory.id).toBe(gifts.ledgerCategory.id);
  });

  it('is refused while a recurring payment runs in it', async () => {
    const subs = await inLedger('Everyday', 'Subscriptions');
    const rule = await addRecurring(
      db,
      { ledgerCategoryId: subs.ledgerCategory.id, subcategoryId: null, amount: 999, note: null, every: 'month', startDate: '2026-12-01', endDate: null },
      today,
      now,
    );
    expect(await refusal(removeCategoryFromLedger(db, subs.ledgerCategory.id, today, now))).toEqual({
      problem: 'recurring-running',
      count: 1,
    });
    expect(await refusal(archiveLedger(db, subs.ledgerCategory.ledgerId, today, now))).toMatchObject({ problem: 'recurring-running' });
    await setRecurringEndDate(db, rule.id, '2026-11-01', now);
    expect((await removeCategoryFromLedger(db, subs.ledgerCategory.id, today, now)).outcome).toBe('archived');
  });
});

describe('archiving and deleting ledgers', () => {
  it('archives and brings back a ledger, but never the last one in use', async () => {
    const travel = await ledger('Travel');
    await archiveLedger(db, travel.id, today, now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Everyday', 'Life', 'Shopping']);
    await restoreLedger(db, travel.id, now);
    expect((await listLedgers(db)).map((l) => l.name)).toContain('Travel');

    for (const name of ['Life', 'Shopping', 'Travel']) await archiveLedger(db, (await ledger(name)).id, today, now);
    expect(await refusal(archiveLedger(db, (await ledger('Everyday')).id, today, now))).toMatchObject({ problem: 'last-ledger' });
  });

  it('deletes a ledger never used, with Undo, and refuses one with spending', async () => {
    const travel = await ledger('Travel');
    const stamp = await deleteLedger(db, travel.id, now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Everyday', 'Life', 'Shopping']);
    await undoDeleteLedger(db, travel.id, stamp, now);
    expect((await getLedgerView(db, travel.id))!.categories).toHaveLength(7);

    const pets = await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [travel.id], now);
    const lc = (await getLedgerView(db, travel.id))!.categories.find((c) => c.category.id === pets.id)!;
    await addExpense(db, { ledgerCategoryId: lc.ledgerCategory.id, subcategoryId: null, amount: 100, date: today, note: null }, now);
    expect(await refusal(deleteLedger(db, travel.id, now))).toEqual({ problem: 'in-use', count: 1 });
  });
});
