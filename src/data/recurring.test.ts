// @vitest-environment node
import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recurringExpenseId, type NewRecurring } from '../domain/recurring.ts';
import { STARTER_CATEGORIES } from '../domain/templates.ts';
import { TallyDatabase } from './db.ts';
import { listMonthExpenses } from './expenses.ts';
import { newId } from './ids.ts';
import { listCategories } from './categories.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { getLedgerEditView } from './ledgerSettings.ts';
import {
  addRecurring,
  catchUpRecurring,
  deleteRecurring,
  InvalidRecurringError,
  listRecurring,
  pauseRecurring,
  removeRecurring,
  restoreRecurring,
  resumeRecurring,
  setRecurringEndDate,
  updateRecurring,
} from './recurring.ts';
import { seedIfEmpty } from './seed.ts';
import { subscriptionsPlacement } from './subscriptions.ts';

const now = new Date('2026-11-28T09:30:00Z');
let db: TallyDatabase;

beforeEach(async () => {
  db = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(db, now);
});

afterEach(async () => {
  await db.delete();
});

/** Everyday's built-in Subscriptions, placed the way the editor places it for a first subscription. */
async function subscriptions() {
  const [ledger] = await listLedgers(db);
  const id = await subscriptionsPlacement(db, ledger!.id, now);
  return { ledgerId: ledger!.id, subs: { ledgerCategory: { id } } };
}

async function everydayCategory(name: string) {
  const [ledger] = await listLedgers(db);
  return (await getLedgerView(db, ledger!.id))!.categories.find((c) => c.category.name === name)!;
}

async function chatGptMonthly(startDate: string): Promise<NewRecurring> {
  const { subs } = await subscriptions();
  return {
    ledgerCategoryId: subs.ledgerCategory.id,
    amount: 2000,
    name: 'ChatGPT',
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
    expect(recurring).not.toHaveProperty('subcategoryId');
    const { ledgerId } = await subscriptions();
    const expenses = await listMonthExpenses(db, ledgerId, '2026-11');
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({
      id: recurringExpenseId(recurring.id, '2026-11-28'),
      amount: 2000,
      date: '2026-11-28',
      recurringId: recurring.id,
      subcategoryId: null,
      note: null,
    });
  });

  it('saves its own name and note, and the expenses it adds carry the note', async () => {
    const subscription = await addRecurring(
      db,
      { ...(await chatGptMonthly('2026-11-28')), name: '  ChatGPT   Plus ', note: '  Work account ' },
      '2026-11-28',
      now,
    );
    expect(subscription).toMatchObject({ name: 'ChatGPT Plus', note: 'Work account', kind: 'subscription' });
    expect((await db.expenses.where('recurringId').equals(subscription.id).toArray())[0]!.note).toBe('Work account');

    const dining = await everydayCategory('Dining');
    const club = await addRecurring(
      db,
      { ...(await chatGptMonthly('2026-11-01')), name: 'Supper club', kind: 'bill', ledgerCategoryId: dining.ledgerCategory.id },
      '2026-11-28',
      now,
    );
    expect(club).toMatchObject({ kind: 'bill', note: null, ledgerCategoryId: dining.ledgerCategory.id });
  });

  it('keeps subscriptions in Subscriptions and bills out of it', async () => {
    const dining = await everydayCategory('Dining');
    const { subs } = await subscriptions();
    const subscription = await chatGptMonthly('2026-11-28');
    await expect(addRecurring(db, { ...subscription, ledgerCategoryId: dining.ledgerCategory.id }, '2026-11-28', now)).rejects.toMatchObject({
      problems: ['wrong-category'],
    });
    await expect(addRecurring(db, { ...subscription, kind: 'bill', ledgerCategoryId: subs.ledgerCategory.id }, '2026-11-28', now)).rejects.toMatchObject({
      problems: ['wrong-category'],
    });
    expect(await db.recurring.count()).toBe(0);
  });

  it('needs a name', async () => {
    const input = { ...(await chatGptMonthly('2026-11-28')), name: '   ' };
    await expect(addRecurring(db, input, '2026-11-28', now)).rejects.toMatchObject({ problems: ['name-missing'] });
    expect(await db.recurring.count()).toBe(0);
  });

  it('repeats every 3 or 6 months from its first payment', async () => {
    const hinge = await addRecurring(
      db,
      { ...(await chatGptMonthly('2026-01-31')), name: 'Hinge', every: '6-months' },
      '2026-11-28',
      now,
    );
    const dates = (await db.expenses.where('recurringId').equals(hinge.id).toArray()).map((e) => e.date).sort();
    expect(dates).toEqual(['2026-01-31', '2026-07-31']);
    await addRecurring(db, { ...(await chatGptMonthly('2026-02-15')), name: 'Quarterly', every: '3-months' }, '2026-11-28', now);
    const quarterlyRule = (await listRecurring(db)).find((r) => r.name === 'Quarterly')!;
    const quarterly = (await db.expenses.where('recurringId').equals(quarterlyRule.id).toArray()).map((e) => e.date).sort();
    expect(quarterly).toEqual(['2026-02-15', '2026-05-15', '2026-08-15', '2026-11-15']);
  });

  it('moves the payments it added to its new category only when asked', async () => {
    const utilities = await everydayCategory('Utilities');
    const dining = await everydayCategory('Dining');
    const bill = { ...(await chatGptMonthly('2026-09-01')), name: 'Rent', kind: 'bill' as const, ledgerCategoryId: utilities.ledgerCategory.id };
    const rule = await addRecurring(db, bill, '2026-11-28', now);
    const next = { ...bill, startDate: '2026-12-01', ledgerCategoryId: dining.ledgerCategory.id };

    await updateRecurring(db, rule.id, next, '2026-11-28', now);
    let past = await db.expenses.where('recurringId').equals(rule.id).toArray();
    expect(past.every((e) => e.ledgerCategoryId !== dining.ledgerCategory.id)).toBe(true);

    await updateRecurring(db, rule.id, { ...next, ledgerCategoryId: utilities.ledgerCategory.id }, '2026-11-28', now);
    await updateRecurring(db, rule.id, next, '2026-11-28', now, { movePast: true });
    past = await db.expenses.where('recurringId').equals(rule.id).toArray();
    expect(past).toHaveLength(3);
    expect(past.every((e) => e.ledgerCategoryId === dining.ledgerCategory.id && e.subcategoryId === null)).toBe(true);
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

describe('deleteRecurring', () => {
  it('deletes the payment and what it added, and the catch-up adds nothing back', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-10-03'), '2026-11-28', now);
    expect(await db.expenses.count()).toBe(2);

    await deleteRecurring(db, recurring.id, now);

    expect(await listRecurring(db)).toEqual([]);
    expect((await db.expenses.toArray()).every((e) => e.deletedAt === now.toISOString())).toBe(true);
    expect(await catchUpRecurring(db, '2027-03-01', now)).toBe(0);
  });
});

describe('schema upgrades', () => {
  it('keeps expenses saved by version 1 and adds the repeat rule to categories', async () => {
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
    await v1.table('categories').bulkAdd([
      { id: 'c1', name: 'Bills', deletedAt: null },
      { id: 'c2', name: 'Subscriptions', deletedAt: null },
      { id: 'c3', name: 'Dining', deletedAt: null },
    ]);
    v1.close();

    const upgraded = new TallyDatabase(name);
    expect(await upgraded.expenses.get('e1')).toMatchObject({ id: 'e1', date: '2026-11-01' });
    expect(await upgraded.recurring.count()).toBe(0);
    const rules = Object.fromEntries(
      (await upgraded.categories.bulkGet(['c1', 'c2', 'c3'])).map((c) => [c!.name, 'recurring' in c!]),
    );
    // Version 3 gave them a type; version 9 moved the type to payments and renamed the two.
    expect(rules).toEqual({ 'Utilities': false, 'Subscriptions': false, Dining: false });
    await upgraded.delete();
  });

  it('adds the repeat rule to a database already at version 2', async () => {
    const name = `test-${newId()}`;
    const v2 = new Dexie(name);
    v2.version(2).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
      recurring: 'id, ledgerCategoryId, updatedAt',
    });
    await v2.table('categories').bulkAdd([
      { id: 'c1', name: 'Bills', deletedAt: null },
      { id: 'c2', name: 'Subscriptions', deletedAt: null },
      { id: 'c3', name: 'Groceries', deletedAt: null },
    ]);
    v2.close();

    const upgraded = new TallyDatabase(name);
    const rules = Object.fromEntries(
      (await upgraded.categories.bulkGet(['c1', 'c2', 'c3'])).map((c) => [c!.name, 'recurring' in c!]),
    );
    expect(rules).toEqual({ 'Utilities': false, 'Subscriptions': false, Groceries: false });
    await upgraded.delete();
  });

  it('adds Giving, Shopping and Travel to a database at version 3 that only has Everyday', async () => {
    const name = `test-${newId()}`;
    const v3 = new Dexie(name);
    v3.version(3).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
      recurring: 'id, ledgerCategoryId, updatedAt',
    });
    const sync = { ownerId: null, updatedAt: now.toISOString(), deletedAt: null };
    // What version 3 saved: the whole starter list and an Everyday ledger without a colour.
    await v3.table('categories').bulkAdd(
      STARTER_CATEGORIES.map((c, index) => ({
        id: `c${index}`,
        // The names of the time: version 9 renames Bills to Utilities.
        name: ({ 'Utilities': 'Bills', 'Subscriptions': 'Subscriptions' } as Record<string, string>)[c.name] ?? c.name,
        icon: c.icon,
        colour: c.colour,
        sortOrder: index,
        archived: false,
        ...sync,
      })),
    );
    await v3.table('ledgers').add({
      id: 'everyday',
      name: 'Everyday',
      icon: 'home',
      period: 'month',
      currency: 'GBP',
      sortOrder: 0,
      archived: false,
      ...sync,
    });
    await v3.table('ledgerCategories').add({ id: 'lc0', ledgerId: 'everyday', categoryId: 'c0', sortOrder: 0, ...sync });
    await v3
      .table('expenses')
      .add({ id: 'e1', ledgerCategoryId: 'lc0', subcategoryId: null, amount: 100, date: '2026-11-01', note: null, recurringId: null, ...sync });
    v3.close();

    const upgraded = new TallyDatabase(name);
    const ledgers = await listLedgers(upgraded);
    expect(ledgers.map((l) => l.name)).toEqual(['Everyday', 'Giving', 'Shopping', 'Travel']);
    expect(ledgers[0]).toMatchObject({ id: 'everyday', colour: 'indigo', icon: 'wallet' });
    expect(await upgraded.categories.count()).toBe(STARTER_CATEGORIES.length);
    expect(await upgraded.expenses.get('e1')).toMatchObject({ ledgerCategoryId: 'lc0', amount: 100 });
    const life = await getLedgerView(upgraded, ledgers[1]!.id);
    const giftsId = STARTER_CATEGORIES.findIndex((c) => c.name === 'Partner');
    // Reuses the Partner category that version 3 saved.
    expect(life!.categories.find((c) => c.category.name === 'Partner')!.category.id).toBe(`c${giftsId}`);
    expect((await upgraded.ledgerCategories.get('lc0'))!.archived).toBe(false);
    await upgraded.delete();
  });

  it('marks every ledger category as not archived when a version 5 database opens', async () => {
    const name = `test-${newId()}`;
    const v5 = new Dexie(name);
    v5.version(5).stores({
      categories: 'id, sortOrder, updatedAt',
      subcategories: 'id, categoryId, updatedAt',
      ledgers: 'id, sortOrder, updatedAt',
      ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
      expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
      recurring: 'id, ledgerCategoryId, updatedAt',
      budgets: 'id, ledgerCategoryId, updatedAt',
    });
    const sync = { ownerId: null, updatedAt: now.toISOString(), deletedAt: null };
    await v5.table('ledgerCategories').bulkAdd([
      { id: 'lc1', ledgerId: 'l1', categoryId: 'c1', sortOrder: 0, ...sync },
      { id: 'lc2', ledgerId: 'l1', categoryId: 'c2', sortOrder: 1, ...sync },
    ]);
    await v5.table('budgets').add({ id: 'b1', ledgerCategoryId: 'lc1', startsFrom: '2026-01', amount: 20000, ...sync });
    v5.close();

    const upgraded = new TallyDatabase(name);
    expect((await upgraded.ledgerCategories.toArray()).map((lc) => lc.archived)).toEqual([false, false]);
    expect(await upgraded.budgets.get('b1')).toMatchObject({ amount: 20000 });
    await upgraded.delete();
  });
});

describe('managing recurring payments', () => {
  it('pauses, then resumes without adding the payments skipped while paused', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-09-03'), '2026-09-10', now);
    await pauseRecurring(db, recurring.id, now);
    expect(await catchUpRecurring(db, '2026-11-29', now)).toBe(0);

    await resumeRecurring(db, recurring.id, '2026-11-29', now);
    expect(await catchUpRecurring(db, '2026-11-29', now)).toBe(0);
    const live = (await db.expenses.toArray()).filter((e) => e.deletedAt === null).map((e) => e.date);
    expect(live).toEqual(['2026-09-03']);
    // The next one is added as normal.
    expect(await catchUpRecurring(db, '2026-12-03', now)).toBe(1);
  });

  it('ends today, and undoes the end', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-11-03'), '2026-11-29', now);
    await setRecurringEndDate(db, recurring.id, '2026-11-29', now);
    expect(await catchUpRecurring(db, '2027-03-01', now)).toBe(0);
    await setRecurringEndDate(db, recurring.id, null, now);
    expect(await catchUpRecurring(db, '2027-01-03', now)).toBe(2);
  });

  it('removes a recurring payment but keeps what it paid', async () => {
    const recurring = await addRecurring(db, await chatGptMonthly('2026-10-03'), '2026-11-29', now);
    await removeRecurring(db, recurring.id, now);
    expect(await listRecurring(db)).toEqual([]);
    expect((await db.expenses.toArray()).filter((e) => e.deletedAt === null)).toHaveLength(2);
    expect(await catchUpRecurring(db, '2027-03-01', now)).toBe(0);
    await restoreRecurring(db, recurring.id, now);
    expect(await listRecurring(db)).toHaveLength(1);
  });

  it('changes the amount from the next payment, keeping past payments', async () => {
    const input = await chatGptMonthly('2026-10-03');
    const recurring = await addRecurring(db, input, '2026-11-29', now);
    const changed = await updateRecurring(db, recurring.id, { ...input, amount: 2500, startDate: '2026-12-03' }, '2026-11-29', now);
    expect(changed.id).toBe(recurring.id);
    expect((await db.expenses.toArray()).map((e) => e.amount)).toEqual([2000, 2000]);
    await catchUpRecurring(db, '2026-12-03', now);
    const december = await db.expenses.get(recurringExpenseId(recurring.id, '2026-12-03'));
    expect(december?.amount).toBe(2500);
  });

  it('moves to a new schedule from a future date, closing the old one', async () => {
    const input = await chatGptMonthly('2026-10-03');
    const recurring = await addRecurring(db, input, '2026-11-29', now);
    const moved = await updateRecurring(db, recurring.id, { ...input, startDate: '2026-12-15' }, '2026-11-29', now);
    expect(moved.id).not.toBe(recurring.id);
    expect((await listRecurring(db)).map((r) => r.id)).toEqual([moved.id]);
    expect(await catchUpRecurring(db, '2026-12-14', now)).toBe(0);
    expect(await catchUpRecurring(db, '2026-12-15', now)).toBe(1);
    expect((await db.expenses.toArray()).filter((e) => e.deletedAt === null)).toHaveLength(3);
    await expect(
      updateRecurring(db, moved.id, { ...input, startDate: '2026-11-20' }, '2026-11-29', now),
    ).rejects.toBeInstanceOf(InvalidRecurringError);
  });
});

describe('the built-in Subscriptions', () => {
  it('is made with the first subscription, placed once per ledger, and kept out of the category lists', async () => {
    const [everyday, life] = await listLedgers(db);
    expect((await db.categories.toArray()).some((c) => c.builtIn === 'subscriptions')).toBe(false);

    const first = await subscriptionsPlacement(db, everyday!.id, now);
    expect(await subscriptionsPlacement(db, everyday!.id, now)).toBe(first);
    const inLife = await subscriptionsPlacement(db, life!.id, now);
    expect(inLife).not.toBe(first);

    const builtIn = (await db.categories.toArray()).filter((c) => c.builtIn === 'subscriptions');
    expect(builtIn).toHaveLength(1);
    expect(builtIn[0]).toMatchObject({ name: 'Subscriptions', icon: 'repeat', colour: 'violet', archived: false });
    // It goes at the end of the ledger.
    const everydayView = (await getLedgerView(db, everyday!.id))!;
    expect(everydayView.categories.at(-1)!.ledgerCategory.id).toBe(first);

    expect((await listCategories(db)).some((item) => item.category.builtIn)).toBe(false);
    const edit = (await getLedgerEditView(db, everyday!.id))!;
    expect(edit.categories.some((c) => c.category.builtIn)).toBe(false);
    expect(edit.otherCategories.some((c) => c.builtIn)).toBe(false);
  });

  it('comes back into a ledger it was taken out of', async () => {
    const [everyday] = await listLedgers(db);
    const id = await subscriptionsPlacement(db, everyday!.id, now);
    await db.ledgerCategories.update(id, { archived: true });
    expect(await subscriptionsPlacement(db, everyday!.id, now)).toBe(id);
    expect((await db.ledgerCategories.get(id))!.archived).toBe(false);
  });
});
