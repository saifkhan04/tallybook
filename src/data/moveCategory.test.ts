// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { budgetInForce } from '../domain/budget.ts';
import { recurringExpenseId } from '../domain/recurring.ts';
import { saveBudgets } from './budgets.ts';
import { TallyDatabase } from './db.ts';
import { addExpense, deleteExpense, listMonthExpenses } from './expenses.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { archiveLedger, removeCategoryFromLedger, setLedgerHidden } from './ledgerSettings.ts';
import { getMoveCategoryView, moveCategory, undoMoveCategory } from './moveCategory.ts';
import { addRecurring, catchUpRecurring, pauseRecurring, removeRecurring } from './recurring.ts';
import { seedIfEmpty } from './seed.ts';

const today = '2026-11-29';
const now = new Date('2026-11-29T10:00:00Z');
const later = new Date('2026-11-29T10:00:03Z');
let db: TallyDatabase;

beforeEach(async () => {
  db = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(db, now);
});
afterEach(async () => { vi.restoreAllMocks(); await db.delete(); });

async function ledger(name: string) { return (await listLedgers(db)).find((l) => l.name === name)!; }
async function placement(ledgerName: string, categoryName: string) {
  const view = (await getLedgerView(db, (await ledger(ledgerName)).id))!;
  return view.categories.find((c) => c.category.name === categoryName)!;
}
async function spend(ledgerCategoryId: string, date = '2026-10-12', amount = 1555) {
  return addExpense(db, { ledgerCategoryId, amount, date, note: 'Sample purchase', subcategoryId: null }, now);
}
const clean = <T extends { updatedAt: string }>(rows: T[]) => rows.map((row) => ({ ...row, updatedAt: '' }))
  .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

it('summarises live past expenses and offers all active destinations in order, including hidden ones', async () => {
  const source = await placement('Life', 'Gifts');
  const everyday = await ledger('Everyday');
  const shopping = await ledger('Shopping');
  await spend(source.ledgerCategory.id, '2025-03-01', 100);
  await spend(source.ledgerCategory.id, today, 200);
  await spend(source.ledgerCategory.id, '2026-12-01', 300);
  const gone = await spend(source.ledgerCategory.id, '2026-10-01', 400);
  await deleteExpense(db, gone.id, now);
  await saveBudgets(db, new Map([[source.ledgerCategory.id, 50000]]), '2026', now);
  await setLedgerHidden(db, everyday.id, true, now);
  await archiveLedger(db, shopping.id, today, now);
  const view = (await getMoveCategoryView(db, source.ledgerCategory.id, today))!;
  expect(view.pastExpenses).toEqual({ count: 2, total: 300 });
  expect(view.futureExpenseCount).toBe(1);
  expect(view.budget).toBe(50000);
  expect(view.destinations.map((d) => [d.ledger.name, d.ledger.hidden])).toEqual([['Everyday', true], ['Travel', false]]);
});

it('leaves history in the old ledger by default, moves future-dated entries and keeps dates and subcategories', async () => {
  const source = await placement('Life', 'Gifts');
  const destination = await ledger('Everyday');
  const old = await spend(source.ledgerCategory.id, '2025-07-02');
  const current = await addExpense(db, { ledgerCategoryId: source.ledgerCategory.id, subcategoryId: source.subcategories[0]!.id, amount: 3210, date: today, note: 'Sample flowers' }, now);
  const future = await spend(source.ledgerCategory.id, '2026-12-03');
  const result = await moveCategory(db, source.ledgerCategory.id, destination.id, false, today, now);
  expect(await db.ledgerCategories.get(source.ledgerCategory.id)).toMatchObject({ archived: true, deletedAt: null });
  expect((await getLedgerView(db, source.ledgerCategory.ledgerId))!.categories.some((c) => c.category.id === source.category.id)).toBe(false);
  expect(await db.expenses.get(old.id)).toEqual(old);
  expect(await db.expenses.get(current.id)).toEqual(current);
  expect(await db.expenses.get(future.id)).toMatchObject({ ...future, ledgerCategoryId: result.snapshot.destination.id });
  expect((await getLedgerView(db, source.ledgerCategory.ledgerId, { includeArchived: true }))!.categories.some((c) => c.category.id === source.category.id)).toBe(true);
  expect(await listMonthExpenses(db, source.ledgerCategory.ledgerId, '2026-11')).toEqual([current]);
});

it('moves history across monthly and yearly ledgers without changing IDs, amounts, notes, dates or tombstones', async () => {
  const source = await placement('Everyday', 'Dining');
  const target = await ledger('Travel');
  const expense = await spend(source.ledgerCategory.id);
  const gone = await spend(source.ledgerCategory.id, '2025-04-02');
  await deleteExpense(db, gone.id, now);
  const result = await moveCategory(db, source.ledgerCategory.id, target.id, true, today, now);
  expect(await db.expenses.get(expense.id)).toEqual({ ...expense, ledgerCategoryId: result.snapshot.destination.id });
  expect(await db.expenses.get(gone.id)).toMatchObject({ ledgerCategoryId: result.snapshot.destination.id, deletedAt: now.toISOString() });
  expect(await listMonthExpenses(db, source.ledgerCategory.ledgerId, '2026-10')).toEqual([]);
  expect((await listMonthExpenses(db, target.id, '2026-10')).map((e) => e.id)).toEqual([expense.id]);
  await undoMoveCategory(db, result.snapshot, later);
  expect(await db.expenses.get(expense.id)).toMatchObject({ ...expense, updatedAt: later.toISOString() });
  expect(await db.expenses.get(gone.id)).toMatchObject({ ledgerCategoryId: source.ledgerCategory.id, deletedAt: now.toISOString() });
});

it('keeps prior budgets in the source, stops its current and planned budgets, and restores exact rows on Undo', async () => {
  const source = await placement('Life', 'Gifts');
  const target = await ledger('Everyday');
  for (const [key, amount] of [['2025', 10000], ['2026', 20000], ['2027', 30000]] as const) {
    await saveBudgets(db, new Map([[source.ledgerCategory.id, amount]]), key, now);
  }
  const before = await db.budgets.where('ledgerCategoryId').equals(source.ledgerCategory.id).toArray();
  const result = await moveCategory(db, source.ledgerCategory.id, target.id, false, today, now);
  const after = await db.budgets.where('ledgerCategoryId').equals(source.ledgerCategory.id).toArray();
  expect(budgetInForce(after, source.ledgerCategory.id, '2025')).toBe(10000);
  expect(budgetInForce(after, source.ledgerCategory.id, '2026')).toBe(0);
  expect(budgetInForce(after, source.ledgerCategory.id, '2027')).toBe(0);
  expect(await db.budgets.where('ledgerCategoryId').equals(result.snapshot.destination.id).count()).toBe(0);
  await undoMoveCategory(db, result.snapshot, later);
  expect(clean(await db.budgets.where('ledgerCategoryId').equals(source.ledgerCategory.id).filter((b) => b.deletedAt === null).toArray())).toEqual(clean(before));
});

it('reuses an existing shared category, keeping its own spending, order and budgets untouched', async () => {
  const source = await placement('Everyday', 'Transport');
  const target = await placement('Travel', 'Transport');
  const own = await spend(target.ledgerCategory.id, '2026-03-01', 2100);
  const moved = await spend(source.ledgerCategory.id, '2026-03-02', 900);
  await saveBudgets(db, new Map([[target.ledgerCategory.id, 35000]]), '2026', now);
  const budgetBefore = await db.budgets.where('ledgerCategoryId').equals(target.ledgerCategory.id).toArray();
  expect((await getMoveCategoryView(db, source.ledgerCategory.id, today))!.destinations.find((d) => d.ledger.id === target.ledgerCategory.ledgerId)!.hasCategory).toBe(true);
  const result = await moveCategory(db, source.ledgerCategory.id, target.ledgerCategory.ledgerId, true, today, now);
  expect(result.snapshot.destination.id).toBe(target.ledgerCategory.id);
  expect(await db.ledgerCategories.where('ledgerId').equals(target.ledgerCategory.ledgerId).filter((lc) => lc.categoryId === source.category.id && lc.deletedAt === null).count()).toBe(1);
  expect(await db.expenses.get(own.id)).toEqual(own);
  expect(await db.budgets.where('ledgerCategoryId').equals(target.ledgerCategory.id).toArray()).toEqual(budgetBefore);
  await undoMoveCategory(db, result.snapshot, later);
  expect((await db.expenses.get(moved.id))!.ledgerCategoryId).toBe(source.ledgerCategory.id);
  expect(await db.expenses.get(own.id)).toEqual(own);
  expect(await db.ledgerCategories.get(target.ledgerCategory.id)).toMatchObject({ archived: false, sortOrder: target.ledgerCategory.sortOrder });
});

it('reactivates an archived destination placement without reviving its stopped budget', async () => {
  const source = await placement('Everyday', 'Transport');
  const target = await placement('Travel', 'Transport');
  await saveBudgets(db, new Map([[target.ledgerCategory.id, 10000]]), '2025', now);
  await removeCategoryFromLedger(db, target.ledgerCategory.id, today, now);
  const before = (await db.ledgerCategories.get(target.ledgerCategory.id))!;
  const budgets = await db.budgets.where('ledgerCategoryId').equals(target.ledgerCategory.id).toArray();
  const result = await moveCategory(db, source.ledgerCategory.id, target.ledgerCategory.ledgerId, false, today, now);
  expect(result.snapshot.destination.id).toBe(before.id);
  expect((await db.ledgerCategories.get(before.id))!.archived).toBe(false);
  expect(await db.budgets.where('ledgerCategoryId').equals(before.id).toArray()).toEqual(budgets);
  await undoMoveCategory(db, result.snapshot, later);
  expect(await db.ledgerCategories.get(before.id)).toEqual({ ...before, updatedAt: later.toISOString() });
});

it('catches up only the source before moving recurring rules, preserving schedules and preventing duplicate payments', async () => {
  const source = await placement('Life', 'Apps & services');
  const target = await ledger('Everyday');
  const input = { ledgerCategoryId: source.ledgerCategory.id, subcategoryId: source.subcategories[0]!.id, amount: 700, name: 'Sample plan', kind: 'subscription' as const, every: 'month' as const, startDate: '2026-10-01', endDate: null };
  const rule = await addRecurring(db, input, '2026-10-01', now);
  await deleteExpense(db, recurringExpenseId(rule.id, '2026-10-01'), now);
  const paused = await addRecurring(db, { ...input, startDate: '2026-12-02' }, today, now);
  await pauseRecurring(db, paused.id, now);
  const ended = await addRecurring(db, { ...input, endDate: '2026-10-01' }, '2026-10-01', now);
  const removed = await addRecurring(db, { ...input, startDate: '2026-12-03' }, today, now);
  await removeRecurring(db, removed.id, now);
  const unrelated = await placement('Everyday', 'Home & utilities');
  const otherRule = await addRecurring(db, { ...input, ledgerCategoryId: unrelated.ledgerCategory.id, subcategoryId: null }, '2026-10-01', now);
  const result = await moveCategory(db, source.ledgerCategory.id, target.id, false, today, now);
  const destinationId = result.snapshot.destination.id;
  expect(await db.recurring.get(rule.id)).toEqual({ ...rule, ledgerCategoryId: destinationId });
  expect(await db.recurring.get(paused.id)).toMatchObject({ ledgerCategoryId: destinationId, paused: true });
  expect(await db.recurring.get(ended.id)).toMatchObject({ ledgerCategoryId: destinationId, endDate: '2026-10-01' });
  expect(await db.recurring.get(removed.id)).toMatchObject({ ledgerCategoryId: source.ledgerCategory.id, deletedAt: now.toISOString() });
  expect(await db.expenses.get(recurringExpenseId(rule.id, '2026-11-01'))).toMatchObject({ ledgerCategoryId: source.ledgerCategory.id });
  expect(await db.expenses.get(recurringExpenseId(otherRule.id, '2026-11-01'))).toBeUndefined();
  await catchUpRecurring(db, '2026-12-02', later);
  expect(await db.expenses.get(recurringExpenseId(rule.id, '2026-12-01'))).toMatchObject({ ledgerCategoryId: destinationId });
  expect((await db.expenses.get(recurringExpenseId(rule.id, '2026-10-01')))!.deletedAt).not.toBeNull();
  expect(await db.expenses.get(recurringExpenseId(paused.id, '2026-12-02'))).toBeUndefined();
  expect(await catchUpRecurring(db, '2026-12-02', later)).toBe(0);
  await undoMoveCategory(db, result.snapshot, later);
  expect(await db.recurring.get(rule.id)).toMatchObject({ ledgerCategoryId: source.ledgerCategory.id });
  expect(await db.recurring.get(paused.id)).toMatchObject({ ledgerCategoryId: source.ledgerCategory.id, paused: true });
});

it('soft-deletes an unused placement created by the move on Undo, but preserves spending entered there afterwards', async () => {
  const source = await placement('Life', 'Gifts');
  const target = await ledger('Travel');
  const first = await moveCategory(db, source.ledgerCategory.id, target.id, false, today, now);
  await undoMoveCategory(db, first.snapshot, later);
  expect((await db.ledgerCategories.get(first.snapshot.destination.id))!.deletedAt).toBe(later.toISOString());
  const second = await moveCategory(db, source.ledgerCategory.id, target.id, false, today, now);
  expect(second.snapshot.destination.id).not.toBe(first.snapshot.destination.id);
  const added = await spend(second.snapshot.destination.id, today);
  await undoMoveCategory(db, second.snapshot, later);
  expect(await db.expenses.get(added.id)).toEqual(added);
  expect(await db.ledgerCategories.get(second.snapshot.destination.id)).toMatchObject({ archived: false, deletedAt: null });
});

it('rolls back every change if the final source update fails', async () => {
  const source = await placement('Life', 'Gifts');
  const target = await ledger('Travel');
  await spend(source.ledgerCategory.id);
  await saveBudgets(db, new Map([[source.ledgerCategory.id, 20000]]), '2025', now);
  const tables = [db.ledgerCategories, db.expenses, db.recurring, db.budgets];
  const before = await Promise.all(tables.map((t) => t.toArray()));
  vi.spyOn(db.ledgerCategories, 'update').mockRejectedValueOnce(new Error('Sample storage failure'));
  await expect(moveCategory(db, source.ledgerCategory.id, target.id, true, today, now)).rejects.toThrow('Sample storage failure');
  expect(await Promise.all(tables.map((t) => t.toArray()))).toEqual(before);
});

it('serialises competing moves, so one category cannot be moved twice', async () => {
  const source = await placement('Life', 'Gifts');
  const [everyday, travel] = await Promise.all([ledger('Everyday'), ledger('Travel')]);
  const results = await Promise.allSettled([
    moveCategory(db, source.ledgerCategory.id, everyday.id, true, today, now),
    moveCategory(db, source.ledgerCategory.id, travel.id, true, today, now),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
});

describe('invalid moves', () => {
  it('refuses the same ledger, missing targets and archived or deleted destinations', async () => {
    const source = await placement('Life', 'Gifts');
    const target = await ledger('Travel');
    await expect(moveCategory(db, source.ledgerCategory.id, source.ledgerCategory.ledgerId, true, today, now)).rejects.toMatchObject({ problem: 'same-ledger' });
    await expect(moveCategory(db, source.ledgerCategory.id, 'missing', true, today, now)).rejects.toMatchObject({ problem: 'destination-unavailable' });
    await db.ledgers.update(target.id, { archived: true });
    await expect(moveCategory(db, source.ledgerCategory.id, target.id, true, today, now)).rejects.toMatchObject({ problem: 'destination-unavailable' });
    await db.ledgers.update(target.id, { archived: false, deletedAt: now.toISOString() });
    await expect(moveCategory(db, source.ledgerCategory.id, target.id, true, today, now)).rejects.toMatchObject({ problem: 'destination-unavailable' });
  });

  it.each(['category', 'ledger', 'placement', 'deleted-placement', 'missing'] as const)('refuses an unavailable source: %s', async (kind) => {
    const source = await placement('Life', 'Gifts');
    const target = await ledger('Travel');
    if (kind === 'category') await db.categories.update(source.category.id, { archived: true });
    if (kind === 'ledger') await db.ledgers.update(source.ledgerCategory.ledgerId, { archived: true });
    if (kind === 'placement') await db.ledgerCategories.update(source.ledgerCategory.id, { archived: true });
    if (kind === 'deleted-placement') await db.ledgerCategories.update(source.ledgerCategory.id, { deletedAt: now.toISOString() });
    const id = kind === 'missing' ? 'missing' : source.ledgerCategory.id;
    expect(await getMoveCategoryView(db, id, today)).toBeUndefined();
    await expect(moveCategory(db, id, target.id, true, today, now)).rejects.toMatchObject({ problem: 'source-unavailable' });
  });

  it('shows no destinations when every other ledger is archived or deleted', async () => {
    const source = await placement('Life', 'Gifts');
    for (const l of await listLedgers(db)) if (l.id !== source.ledgerCategory.ledgerId) await archiveLedger(db, l.id, today, now);
    expect((await getMoveCategoryView(db, source.ledgerCategory.id, today))!.destinations).toEqual([]);
  });
});
