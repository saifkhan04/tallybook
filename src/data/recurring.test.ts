// @vitest-environment node
import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringExpenseId, type NewRecurring } from '../domain/recurring.ts';
import { TallyDatabase } from './db.ts';
import { listMonthExpenses } from './expenses.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { addRecurring, catchUpRecurring, InvalidRecurringError, listRecurring } from './recurring.ts';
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

async function subscriptions() {
  const [ledger] = await listLedgers(db);
  const view = (await getLedgerView(db, ledger!.id))!;
  const subs = view.categories.find((c) => c.category.name === 'Subscriptions')!;
  return { ledgerId: ledger!.id, subs, chatGpt: subs.subcategories.find((s) => s.name === 'ChatGPT')! };
}

async function chatGptMonthly(startDate: string): Promise<NewRecurring> {
  const { subs, chatGpt } = await subscriptions();
  return {
    ledgerCategoryId: subs.ledgerCategory.id,
    subcategoryId: chatGpt.id,
    amount: 2000,
    note: null,
    kind: 'subscription',
    every: 'month',
    startDate,
    endDate: null,
  };
}

describe('addRecurring', () => {
  it('saves the payment and adds the first expense when it starts today', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-11-28'), '2026-11-28', now);

    expect(await listRecurring(db)).toEqual([recurring]);
    const { ledgerId } = await subscriptions();
    const expenses = await listMonthExpenses(db, ledgerId, '2026-11');
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({
      id: recurringExpenseId(recurring.id, '2026-11-28'),
      amount: 2000,
      date: '2026-11-28',
      recurringId: recurring.id,
    });
  });

  it('adds nothing yet when it starts in the future', async () => {
    await addRecurring(db, await chatGptMonthly('2026-12-03'), '2026-11-28', now);
    expect(await db.expenses.count()).toBe(0);
  });

  it('adds the past payments when it started earlier', async () => {
    await addRecurring(db, await chatGptMonthly('2026-09-01'), '2026-11-28', now);
    const dates = (await db.expenses.toArray()).map((e) => e.date).sort();
    expect(dates).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
  });

  it('rejects invalid payments and saves nothing', async () => {
    const input = await chatGptMonthly('2026-11-28');
    await expect(addRecurring(db, { ...input, endDate: '2026-11-01' }, '2026-11-28', now)).rejects.toBeInstanceOf(
      InvalidRecurringError,
    );
    await expect(addRecurring(db, { ...input, ledgerCategoryId: 'nope' }, '2026-11-28', now)).rejects.toBeInstanceOf(
      InvalidRecurringError,
    );
    expect(await db.recurring.count()).toBe(0);
    expect(await db.expenses.count()).toBe(0);
  });
});

describe('catchUpRecurring', () => {
  it('adds payments as their day comes, once each', async () => {
    await addRecurring(db, await chatGptMonthly('2026-11-03'), '2026-11-28', now);
    expect(await db.expenses.count()).toBe(1);

    expect(await catchUpRecurring(db, '2026-12-02', now)).toBe(0);
    expect(await catchUpRecurring(db, '2026-12-03', now)).toBe(1);
    expect(await catchUpRecurring(db, '2026-12-03', now)).toBe(0);
    expect(await catchUpRecurring(db, '2027-02-10', now)).toBe(2);
    expect(await db.expenses.count()).toBe(4);
  });

  it("doesn't bring back a payment that was deleted", async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-11-03'), '2026-11-28', now);
    await db.expenses.update(recurringExpenseId(recurring.id, '2026-11-03'), { deletedAt: now.toISOString() });
    expect(await catchUpRecurring(db, '2026-11-28', now)).toBe(0);
  });

  it('skips paused and deleted payments', async () => {
    const paused = await addRecurring(db, await chatGptMonthly('2026-11-03'), '2026-11-28', now);
    const deleted = await addRecurring(db, await chatGptMonthly('2026-11-05'), '2026-11-28', now);
    await db.recurring.update(paused.id, { paused: true });
    await db.recurring.update(deleted.id, { deletedAt: now.toISOString() });
    expect(await catchUpRecurring(db, '2027-01-28', now)).toBe(0);
  });

  it('gives two devices the same expense IDs, so sync merges them', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-11-03'), '2026-11-28', now);
    await catchUpRecurring(db, '2026-12-03', now);
    const ids = (await db.expenses.toArray()).map((e) => e.id).sort();
    expect(ids).toEqual(
      [recurringExpenseId(recurring.id, '2026-11-03'), recurringExpenseId(recurring.id, '2026-12-03')].sort(),
    );
  });
});

describe('schema upgrade', () => {
  it('keeps expenses saved by version 1', async () => {
    const name = `test-${newId()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], updatedAt',
    });
    await v1.table('expenses').add({ id: 'e1', date: '2026-11-01', ledgerCategoryId: 'lc', recurringId: null });
    v1.close();

    const upgraded = new TallyDatabase(name);
    expect(await upgraded.expenses.get('e1')).toMatchObject({ id: 'e1', date: '2026-11-01' });
    expect(await upgraded.recurring.count()).toBe(0);
    await upgraded.delete();
  });
});
