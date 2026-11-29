// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TallyDatabase } from './db.ts';
import {
  addExpense,
  deleteExpense,
  firstExpenseDateAnywhere,
  InvalidExpenseError,
  listTransactions,
  listMonthExpenses,
  restoreExpense,
  spentThisPeriod,
  updateExpense,
} from './expenses.ts';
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

async function everyday() {
  const [ledger] = await listLedgers(db);
  const view = await getLedgerView(db, ledger!.id);
  return view!;
}

describe('seedIfEmpty', () => {
  it('creates the Everyday ledger with its six categories in order', async () => {
    const view = await everyday();
    expect(view.ledger).toMatchObject({ name: 'Everyday', period: 'month', currency: 'GBP', hidden: false });
    expect(view.categories.map((c) => c.category.name)).toEqual([
      'Utilities',
      'Dining',
      'Food on the go',
      'Groceries',
      'Transport',
      'Entertainment',
    ]);
    const onTheGo = view.categories.find((c) => c.category.name === 'Food on the go')!;
    expect(onTheGo.subcategories.map((s) => s.name)).toEqual([
      'Delivery',
      'Takeaway',
      'Meal deals',
      'Quick bites',
      'Coffee to go',
    ]);
  });

  it('saves the whole starter category list with sync fields', async () => {
    const categories = await db.categories.toArray();
    // Subscriptions isn't a starter: it's made with the first subscription.
    expect(categories).toHaveLength(21);
    expect(categories.some((c) => c.name === 'Subscriptions' || c.builtIn)).toBe(false);
    // Bills and subscriptions are payment types now, so no category has a type of its own.
    expect(categories.every((c) => !('recurring' in c))).toBe(true);
    expect(categories[0]).toMatchObject({ ownerId: null, deletedAt: null, updatedAt: now.toISOString() });
  });

  it('does nothing the second time', async () => {
    await seedIfEmpty(db, now);
    expect(await db.ledgers.count()).toBe(4);
    expect(await db.categories.count()).toBe(21);
  });

  it('creates Everyday, Giving, Shopping and Travel with their templates', async () => {
    const ledgers = await listLedgers(db);
    expect(ledgers.map((l) => [l.name, l.period, l.colour])).toEqual([
      ['Everyday', 'month', 'indigo'],
      ['Giving', 'year', 'violet'],
      ['Shopping', 'year', 'amber'],
      ['Travel', 'year', 'sky'],
    ]);
    const names = async (index: number) =>
      (await getLedgerView(db, ledgers[index]!.id))!.categories.map((c) => c.category.name);
    expect(await names(1)).toEqual(['Partner', 'Family', 'Friends', 'Charity']);
    expect((await getLedgerView(db, ledgers[1]!.id))!.categories.map((c) => c.category.colour)).toEqual(['rose', 'amber', 'teal', 'green']);
    expect(await names(2)).toEqual(['Clothes', 'Electronics', 'Tech accessories', 'Home', 'Fitness', 'Self care']);
    expect(await names(3)).toEqual([
      'Flights',
      'Accommodation',
      'Visa and documents',
      'Transport',
      'Food and drink',
      'Entertainment',
      'Shopping',
    ]);
  });

  it('shares one category between ledgers but places it separately in each', async () => {
    const ledgers = await listLedgers(db);
    const entertainment = async (ledgerId: string) =>
      (await getLedgerView(db, ledgerId))!.categories.find((c) => c.category.name === 'Entertainment')!;
    const inEveryday = await entertainment(ledgers[0]!.id);
    const inTravel = await entertainment(ledgers[3]!.id);
    expect(inTravel.category.id).toBe(inEveryday.category.id);
    expect(inTravel.ledgerCategory.id).not.toBe(inEveryday.ledgerCategory.id);
  });
});

describe('expenses', () => {
  it('saves an expense and lists it in its month', async () => {
    const view = await everyday();
    const onTheGo = view.categories.find((c) => c.category.name === 'Food on the go')!;
    const quickBites = onTheGo.subcategories.find((s) => s.name === 'Quick bites')!;

    const saved = await addExpense(
      db,
      {
        ledgerCategoryId: onTheGo.ledgerCategory.id,
        subcategoryId: quickBites.id,
        amount: 645,
        date: '2026-11-28',
        note: 'Sandwich and coffee',
      },
      now,
    );

    expect(saved).toMatchObject({ amount: 645, recurringId: null, ownerId: null, deletedAt: null });
    expect(await listMonthExpenses(db, view.ledger.id, '2026-11')).toEqual([saved]);
    expect(await listMonthExpenses(db, view.ledger.id, '2026-12')).toEqual([]);
  });

  it('lists newest first and leaves out deleted expenses', async () => {
    const view = await everyday();
    const lc = view.categories[0]!.ledgerCategory.id;
    const base = { ledgerCategoryId: lc, subcategoryId: null, note: null };
    const older = await addExpense(db, { ...base, amount: 100, date: '2026-11-01' }, now);
    const newer = await addExpense(db, { ...base, amount: 200, date: '2026-11-30' }, now);
    const gone = await addExpense(db, { ...base, amount: 300, date: '2026-11-15' }, now);
    await db.expenses.update(gone.id, { deletedAt: now.toISOString() });

    const listed = await listMonthExpenses(db, view.ledger.id, '2026-11');
    expect(listed.map((e) => e.id)).toEqual([newer.id, older.id]);
  });

  it('rejects invalid expenses', async () => {
    const view = await everyday();
    const lc = view.categories[0]!.ledgerCategory.id;
    await expect(
      addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 0, date: '2026-11-28', note: null }, now),
    ).rejects.toBeInstanceOf(InvalidExpenseError);
    await expect(
      addExpense(db, { ledgerCategoryId: 'nope', subcategoryId: null, amount: 100, date: '2026-11-28', note: null }, now),
    ).rejects.toBeInstanceOf(InvalidExpenseError);
  });

  it('rejects a subcategory from another category', async () => {
    const view = await everyday();
    const bills = view.categories[0]!;
    const otherSub = view.categories[3]!.subcategories[0]!;
    await expect(
      addExpense(
        db,
        { ledgerCategoryId: bills.ledgerCategory.id, subcategoryId: otherSub.id, amount: 100, date: '2026-11-28', note: null },
        now,
      ),
    ).rejects.toThrow('Subcategory is not in this category');
  });
});

describe('editing expenses', () => {
  it('changes an expense and keeps its ID', async () => {
    const view = await everyday();
    const dining = view.categories.find((c) => c.category.name === 'Dining')!;
    const groceries = view.categories.find((c) => c.category.name === 'Groceries')!;
    const saved = await addExpense(
      db,
      { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: null, amount: 1250, date: '2026-11-20', note: null },
      now,
    );
    const later = new Date('2026-11-28T10:00:00Z');
    const changed = await updateExpense(
      db,
      saved.id,
      {
        ledgerCategoryId: groceries.ledgerCategory.id,
        subcategoryId: groceries.subcategories[0]!.id,
        amount: 1300,
        date: '2026-11-21',
        note: 'Market',
      },
      later,
    );
    expect(changed).toMatchObject({ id: saved.id, amount: 1300, date: '2026-11-21', note: 'Market', recurringId: null });
    expect(changed.updatedAt).toBe(later.toISOString());
    expect(await db.expenses.count()).toBe(1);
  });

  it('moves an expense to another ledger, as the same expense', async () => {
    const [everydayLedger, life] = await listLedgers(db);
    const view = (await getLedgerView(db, everydayLedger!.id))!;
    const lifeView = (await getLedgerView(db, life!.id))!;
    const gifts = lifeView.categories.find((c) => c.category.name === 'Partner')!;
    const saved = await addExpense(
      db,
      { ledgerCategoryId: view.categories[2]!.ledgerCategory.id, subcategoryId: null, amount: 4000, date: '2026-11-20', note: 'Flowers' },
      now,
    );

    await updateExpense(
      db,
      saved.id,
      { ledgerCategoryId: gifts.ledgerCategory.id, subcategoryId: null, amount: 4000, date: '2026-11-20', note: 'Flowers' },
      now,
    );

    expect(await listMonthExpenses(db, everydayLedger!.id, '2026-11')).toEqual([]);
    expect((await listMonthExpenses(db, life!.id, '2026-11')).map((e) => e.id)).toEqual([saved.id]);
    expect(await db.expenses.count()).toBe(1);
  });

  it('refuses invalid changes and deleted expenses', async () => {
    const view = await everyday();
    const lc = view.categories[0]!.ledgerCategory.id;
    const base = { ledgerCategoryId: lc, subcategoryId: null, note: null, date: '2026-11-20' };
    const saved = await addExpense(db, { ...base, amount: 500 }, now);
    await expect(updateExpense(db, saved.id, { ...base, amount: 0 }, now)).rejects.toBeInstanceOf(InvalidExpenseError);
    await deleteExpense(db, saved.id, now);
    await expect(updateExpense(db, saved.id, { ...base, amount: 600 }, now)).rejects.toThrow(/no longer exists/);
  });

  it('deletes and restores an expense', async () => {
    const view = await everyday();
    const lc = view.categories[0]!.ledgerCategory.id;
    const saved = await addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount: 500, date: '2026-11-20', note: null }, now);
    await deleteExpense(db, saved.id, now);
    expect(await listMonthExpenses(db, view.ledger.id, '2026-11')).toEqual([]);
    await restoreExpense(db, saved.id, now);
    expect((await listMonthExpenses(db, view.ledger.id, '2026-11')).map((e) => e.id)).toEqual([saved.id]);
  });
});

describe('listTransactions', () => {
  it('filters by dates, ledger and category, newest first', async () => {
    const [everydayLedger, , , travel] = await listLedgers(db);
    const everydayView = (await getLedgerView(db, everydayLedger!.id))!;
    const travelView = (await getLedgerView(db, travel!.id))!;
    const transport = (view: typeof everydayView) => view.categories.find((c) => c.category.name === 'Transport')!;
    const dining = everydayView.categories.find((c) => c.category.name === 'Dining')!;
    const add = (lc: string, amount: number, date: string) =>
      addExpense(db, { ledgerCategoryId: lc, subcategoryId: null, amount, date, note: null }, now);
    const bus = await add(transport(everydayView).ledgerCategory.id, 300, '2026-11-02');
    const train = await add(transport(travelView).ledgerCategory.id, 4500, '2026-11-20');
    const dinner = await add(dining.ledgerCategory.id, 2000, '2026-11-10');
    await add(dining.ledgerCategory.id, 1500, '2026-10-30');

    const ids = async (filter: Partial<Parameters<typeof listTransactions>[1]>) =>
      (await listTransactions(db, { first: '2026-11-01', last: '2026-11-30', ledgerId: null, categoryId: null, ...filter })).map(
        (e) => e.id,
      );
    expect(await ids({})).toEqual([train.id, dinner.id, bus.id]);
    expect(await ids({ ledgerId: everydayLedger!.id })).toEqual([dinner.id, bus.id]);
    // A category shared by two ledgers matches in both.
    expect(await ids({ categoryId: transport(everydayView).category.id })).toEqual([train.id, bus.id]);
    expect(await ids({ ledgerId: travel!.id, categoryId: transport(travelView).category.id })).toEqual([train.id]);
    expect(await firstExpenseDateAnywhere(db)).toBe('2026-10-30');
  });
});

describe('spentThisPeriod', () => {
  it('adds up this month for a monthly ledger and this year for a yearly one', async () => {
    const ledgers = await listLedgers(db);
    const [everydayLedger, life] = ledgers;
    const first = async (ledgerId: string) => (await getLedgerView(db, ledgerId))!.categories[0]!.ledgerCategory.id;
    const add = async (ledgerId: string, amount: number, date: string) =>
      addExpense(db, { ledgerCategoryId: await first(ledgerId), subcategoryId: null, amount, date, note: null }, now);
    await add(everydayLedger!.id, 1000, '2026-11-02');
    await add(everydayLedger!.id, 500, '2026-10-30');
    await add(life!.id, 2500, '2026-02-14');
    await add(life!.id, 4000, '2025-12-20');

    const spent = await spentThisPeriod(db, ledgers, '2026-11-28');
    expect(spent.get(everydayLedger!.id)).toBe(1000);
    expect(spent.get(life!.id)).toBe(2500);
    expect(spent.get(ledgers[3]!.id)).toBe(0);
  });
});

describe('newId', () => {
  it('makes v4 UUIDs', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
