// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { budgetInForce } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets, saveLedgerBudgets } from './budgets.ts';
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
  runningPaymentNames,
  restoreLedger,
  setLedgerHidden,
  undoDeleteLedger,
  updateLedger,
} from './ledgerSettings.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { addRecurring } from './recurring.ts';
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
    // A category budget alone gives the ledger no total; its own total is what's listed.
    await saveBudgets(db, new Map([[dining.ledgerCategory.id, 20000]]), '2026-11', now);
    expect((await listLedgerItems(db, today))[0]!.budget).toBe(0);
    await saveLedgerBudgets(db, dining.ledgerCategory.ledgerId, { total: { amount: 150000, auto: false }, categories: new Map() }, '2026-11', now);
    const items = await listLedgerItems(db, today);
    expect(items.map((i) => [i.ledger.name, i.categoryCount, i.budget])).toEqual([
      ['Everyday', 6, 150000],
      ['Giving', 4, 0],
      ['Shopping', 6, 0],
      ['Travel', 7, 0],
    ]);
    await reorderLedgers(db, items.map((i) => i.ledger.id).reverse(), now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Travel', 'Shopping', 'Giving', 'Everyday']);
  });

  it('renames a ledger, and changes its period only while it has no spending or budgets', async () => {
    const life = await ledger('Giving');
    await updateLedger(db, life.id, { name: 'Giving stuff', icon: 'gift', colour: 'rose', period: 'month' }, now);
    expect(await db.ledgers.get(life.id)).toMatchObject({ name: 'Giving stuff', icon: 'gift', colour: 'rose', period: 'month' });
    expect(await refusal(updateLedger(db, life.id, { name: 'everyday' }, now))).toMatchObject({ problem: 'name-taken' });

    const dining = await inLedger('Everyday', 'Dining');
    await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: null, amount: 500, date: today, note: null }, now);
    expect((await getLedgerEditView(db, dining.ledgerCategory.ledgerId))!.periodFixed).toBe(true);
    expect(await refusal(updateLedger(db, dining.ledgerCategory.ledgerId, { period: 'year' }, now))).toMatchObject({
      problem: 'period-fixed',
    });
  });

  it('reorders a ledger’s categories and offers the shared ones it doesn’t have', async () => {
    const life = await ledger('Giving');
    const view = (await getLedgerEditView(db, life.id))!;
    expect(view.categories.map((c) => c.category.name)).toEqual(['Partner', 'Family', 'Friends', 'Charity']);
    expect(view.otherCategories.map((c) => c.name)).toContain('Dining');
    expect(view.otherCategories.map((c) => c.name)).not.toContain('Partner');
    await reorderLedgerCategories(db, [...view.categories].reverse().map((c) => c.ledgerCategory.id), now);
    expect((await getLedgerEditView(db, life.id))!.categories.map((c) => c.category.name)).toEqual([
      'Charity',
      'Friends',
      'Family',
      'Partner',
    ]);
  });
});

describe('taking a category out of a ledger', () => {
  it('deletes one never used there, and keeps one with spending for its history', async () => {
    const charity = await inLedger('Giving', 'Charity');
    const charityOut = await removeCategoryFromLedger(db, charity.ledgerCategory.id, today, now);
    expect(charityOut.outcome).toBe('deleted');

    const gifts = await inLedger('Giving', 'Partner');
    await saveBudgets(db, new Map([[gifts.ledgerCategory.id, 150000]]), '2026', now);
    await addExpense(db, { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 2500, date: '2026-05-01', note: null }, now);
    const giftsOut = await removeCategoryFromLedger(db, gifts.ledgerCategory.id, today, now);
    expect(giftsOut.outcome).toBe('archived');

    const lifeId = gifts.ledgerCategory.ledgerId;
    expect((await getLedgerView(db, lifeId))!.categories.map((c) => c.category.name)).toEqual(['Family', 'Friends']);
    expect((await getLedgerView(db, lifeId, { includeArchived: true }))!.categories.map((c) => c.category.name)).toContain('Partner');
    // This year's budget is 0 now; Undo brings it back.
    expect(budgetInForce(await listLedgerBudgets(db, lifeId), gifts.ledgerCategory.id, '2026')).toBe(0);
    await restoreCategoryToLedger(db, gifts.ledgerCategory.id, giftsOut.snapshots, now);
    expect(budgetInForce(await listLedgerBudgets(db, lifeId), gifts.ledgerCategory.id, '2026')).toBe(150000);
    await restoreCategoryToLedger(db, charity.ledgerCategory.id, charityOut.snapshots, now);
    expect((await getLedgerView(db, lifeId))!.categories).toHaveLength(4);
  });

  it('adding it back later restores the same place, with its history', async () => {
    const gifts = await inLedger('Giving', 'Partner');
    await addExpense(db, { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 2500, date: '2026-05-01', note: null }, now);
    await removeCategoryFromLedger(db, gifts.ledgerCategory.id, today, now);
    await addCategoryToLedger(db, gifts.category.id, gifts.ledgerCategory.ledgerId, now);
    const back = await inLedger('Giving', 'Partner');
    expect(back.ledgerCategory.id).toBe(gifts.ledgerCategory.id);
  });

  it('ends the payments still running in it there, and Undo starts them again', async () => {
    const subs = await inLedger('Everyday', 'Utilities');
    const rule = await addRecurring(
      db,
      { ledgerCategoryId: subs.ledgerCategory.id, amount: 999, name: 'Sample', note: null, kind: 'bill', every: 'month', startDate: '2026-12-01', endDate: null },
      today,
      now,
    );
    expect(await runningPaymentNames(db, subs.ledgerCategory.id, today)).toEqual(['Sample']);
    // A ledger can't be archived while payments run in it.
    expect(await refusal(archiveLedger(db, subs.ledgerCategory.ledgerId, today, now))).toMatchObject({ problem: 'recurring-running' });

    const removed = await removeCategoryFromLedger(db, subs.ledgerCategory.id, today, now);
    expect(removed.outcome).toBe('archived');
    expect((await db.recurring.get(rule.id))!.endDate).toBe(today);
    expect(await runningPaymentNames(db, subs.ledgerCategory.id, today)).toEqual([]);

    await restoreCategoryToLedger(db, subs.ledgerCategory.id, removed.snapshots, now, removed.endedPayments);
    expect((await db.recurring.get(rule.id))!.endDate).toBeNull();
    expect((await db.ledgerCategories.get(subs.ledgerCategory.id))!.archived).toBe(false);
  });
});

describe('archiving and deleting ledgers', () => {
  it('archives and brings back a ledger, but never the last one in use', async () => {
    const travel = await ledger('Travel');
    await archiveLedger(db, travel.id, today, now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Everyday', 'Giving', 'Shopping']);
    await restoreLedger(db, travel.id, now);
    expect((await listLedgers(db)).map((l) => l.name)).toContain('Travel');

    for (const name of ['Giving', 'Shopping', 'Travel']) await archiveLedger(db, (await ledger(name)).id, today, now);
    expect(await refusal(archiveLedger(db, (await ledger('Everyday')).id, today, now))).toMatchObject({ problem: 'last-ledger' });
  });

  it('deletes a ledger never used, with Undo, and refuses one with spending', async () => {
    const travel = await ledger('Travel');
    const stamp = await deleteLedger(db, travel.id, now);
    expect((await listLedgers(db)).map((l) => l.name)).toEqual(['Everyday', 'Giving', 'Shopping']);
    await undoDeleteLedger(db, travel.id, stamp, now);
    expect((await getLedgerView(db, travel.id))!.categories).toHaveLength(7);

    const pets = await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [travel.id], now);
    const lc = (await getLedgerView(db, travel.id))!.categories.find((c) => c.category.id === pets.id)!;
    await addExpense(db, { ledgerCategoryId: lc.ledgerCategory.id, subcategoryId: null, amount: 100, date: today, note: null }, now);
    expect(await refusal(deleteLedger(db, travel.id, now))).toEqual({ problem: 'in-use', count: 1 });
  });
});


describe('switcher visibility', () => {
  const changed = new Date('2026-11-29T12:00:00Z');

  it('keeps hidden ledgers usable, saves timestamps, and can show them again', async () => {
    const life = await ledger('Giving');
    await setLedgerHidden(db, life.id, true, changed);
    expect(await db.ledgers.get(life.id)).toMatchObject({ hidden: true, updatedAt: changed.toISOString(), archived: false });
    expect((await listLedgers(db)).map((l) => l.id)).toContain(life.id);
    expect((await getLedgerView(db, life.id))!.categories).toHaveLength(4);
    const gifts = await inLedger('Giving', 'Partner');
    await addExpense(db, { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 500, date: today, note: null }, changed);
    await saveLedgerBudgets(db, life.id, { total: { amount: 0, auto: true }, categories: new Map([[gifts.ledgerCategory.id, 10000]]) }, '2026', changed);
    expect((await listLedgerItems(db, today)).find((i) => i.ledger.id === life.id)!.budget).toBe(10000);
    await setLedgerHidden(db, life.id, false, changed);
    expect((await db.ledgers.get(life.id))!.hidden).toBe(false);
  });

  it('serialises simultaneous hides so the last visible ledger stays shown', async () => {
    const ledgers = await listLedgers(db);
    const results = await Promise.all(ledgers.map((l) => refusal(setLedgerHidden(db, l.id, true, changed))));
    expect(results.filter((r) => r?.problem === 'last-visible-ledger')).toHaveLength(1);
    const [last] = (await listLedgers(db)).filter((l) => !l.hidden);
    expect(last).toBeDefined();
    await setLedgerHidden(db, last!.id, false, changed); // An unchanged value is allowed.
    expect(await refusal(setLedgerHidden(db, last!.id, true, changed))).toMatchObject({ problem: 'last-visible-ledger' });
  });

  it('refuses changes to archived, deleted or missing ledgers', async () => {
    const life = await ledger('Giving');
    const travel = await ledger('Travel');
    await archiveLedger(db, life.id, today, now);
    await deleteLedger(db, travel.id, now);
    for (const id of [life.id, travel.id, 'missing']) {
      expect(await refusal(setLedgerHidden(db, id, true, changed))).toMatchObject({ problem: 'not-found' });
    }
  });

  it.each(['archive', 'delete'] as const)('%s promotes the first hidden active ledger in display order, and supports Undo', async (action) => {
    const ledgers = await listLedgers(db);
    const [everyday, life, shopping, travel] = ledgers;
    await archiveLedger(db, life!.id, today, now);
    await deleteLedger(db, shopping!.id, now);
    await setLedgerHidden(db, travel!.id, true, now);
    // Archived and deleted rows sort before Travel and must never be promoted.
    await db.ledgers.update(life!.id, { hidden: true });
    await db.ledgers.update(shopping!.id, { hidden: true });
    const stamp = action === 'archive'
      ? await archiveLedger(db, everyday!.id, today, changed)
      : await deleteLedger(db, everyday!.id, changed);
    expect(await listLedgers(db)).toEqual([expect.objectContaining({ id: travel!.id, hidden: false, updatedAt: changed.toISOString() })]);
    expect((await db.ledgers.get(life!.id))!.hidden).toBe(true);
    expect((await db.ledgers.get(shopping!.id))!.hidden).toBe(true);
    if (action === 'archive') await restoreLedger(db, everyday!.id, changed);
    else await undoDeleteLedger(db, everyday!.id, stamp!, changed);
    expect((await listLedgers(db)).filter((l) => !l.hidden).map((l) => l.id)).toEqual([everyday!.id, travel!.id]);
  });

  it.each(['archive', 'delete'] as const)('%s follows reordered ledgers when promoting, and leaves other hidden ledgers alone', async (action) => {
    const [everyday, life, shopping, travel] = await listLedgers(db);
    for (const l of [life!, shopping!, travel!]) await setLedgerHidden(db, l.id, true, now);
    await reorderLedgers(db, [travel!.id, shopping!.id, life!.id, everyday!.id], now);
    if (action === 'archive') await archiveLedger(db, everyday!.id, today, changed);
    else await deleteLedger(db, everyday!.id, changed);
    expect((await listLedgers(db)).map((l) => [l.name, l.hidden])).toEqual([
      ['Travel', false], ['Shopping', true], ['Giving', true],
    ]);
  });

  it('does not promote on a refused archive or delete, or while another visible ledger exists', async () => {
    const [everyday, life, shopping, travel] = await listLedgers(db);
    for (const l of [life!, shopping!, travel!]) await setLedgerHidden(db, l.id, true, now);
    const bills = await inLedger('Everyday', 'Utilities');
    await addRecurring(db, { ledgerCategoryId: bills.ledgerCategory.id, amount: 999, name: 'Sample', note: null, kind: 'bill', every: 'month', startDate: '2026-12-01', endDate: null }, today, now);
    expect(await refusal(archiveLedger(db, everyday!.id, today, changed))).toMatchObject({ problem: 'recurring-running' });
    expect(await refusal(deleteLedger(db, everyday!.id, changed))).toMatchObject({ problem: 'in-use' });
    expect((await listLedgers(db)).filter((l) => !l.hidden).map((l) => l.id)).toEqual([everyday!.id]);
    await setLedgerHidden(db, life!.id, false, now);
    await archiveLedger(db, life!.id, today, changed);
    expect((await db.ledgers.get(travel!.id))!.hidden).toBe(true);
    expect((await db.ledgers.get(shopping!.id))!.hidden).toBe(true);
  });

  it('reorders each Settings group without disturbing the order or visibility of the others', async () => {
    const [everyday, life, shopping, travel] = await listLedgers(db);
    await setLedgerHidden(db, life!.id, true, now);
    await setLedgerHidden(db, travel!.id, true, now);
    await reorderLedgers(db, [shopping!.id, everyday!.id], changed);
    expect((await listLedgers(db)).map((l) => [l.name, l.hidden])).toEqual([
      ['Shopping', false], ['Giving', true], ['Everyday', false], ['Travel', true],
    ]);
    await reorderLedgers(db, [travel!.id, life!.id], changed);
    expect((await listLedgers(db)).map((l) => [l.name, l.sortOrder, l.hidden])).toEqual([
      ['Shopping', 0, false], ['Travel', 1, true], ['Everyday', 2, false], ['Giving', 3, true],
    ]);
  });
});
