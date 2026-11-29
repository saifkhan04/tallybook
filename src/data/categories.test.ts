// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkName } from '../domain/category.ts';
import { budgetInForce } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets } from './budgets.ts';
import {
  addCategoryToLedger,
  deleteCategory,
  undoDeleteCategory,
  addSubcategory,
  archiveCategory,
  CategoryChangeError,
  createCategory,
  getCategoryEditView,
  listCategories,
  removeSubcategory,
  renameSubcategory,
  reorderSubcategories,
  restoreSubcategory,
  restoreCategory,
  updateCategory,
} from './categories.ts';
import { TallyDatabase } from './db.ts';
import { addExpense } from './expenses.ts';
import { newId } from './ids.ts';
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

async function everydayCategory(name: string) {
  const [everyday] = await listLedgers(db);
  const view = (await getLedgerView(db, everyday!.id))!;
  return view.categories.find((c) => c.category.name === name)!;
}

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CategoryChangeError) return { problem: error.problem, count: error.count };
    throw error;
  }
  return null;
};

describe('checkName', () => {
  it('needs a name that is short enough and differs from the others, ignoring case and spaces', () => {
    expect(checkName('  ', [])).toBe('name-missing');
    expect(checkName('x'.repeat(41), [])).toBe('name-too-long');
    expect(checkName(' dining ', ['Dining'])).toBe('name-taken');
    expect(checkName('Dining  out', ['Dining'])).toBeNull();
  });
});

describe('categories', () => {
  it('lists the shared list with the ledgers each category is in', async () => {
    const list = await listCategories(db);
    const subscriptions = list.find((c) => c.category.name === 'Subscriptions')!;
    expect(subscriptions.ledgers.map((l) => l.name)).toEqual(['Everyday', 'Life']);
    expect(subscriptions.subcategoryCount).toBe(0);
    expect(list.find((c) => c.category.name === 'Charity')!.subcategoryCount).toBe(0);
  });

  it('creates a category at the end of the list, refusing a name already used', async () => {
    const created = await createCategory(db, { name: ' Pets ', icon: 'heart', colour: 'lime' }, [], now);
    expect(created).toMatchObject({ name: 'Pets' });
    const list = await listCategories(db);
    expect(list.at(-1)!.category.id).toBe(created.id);
    expect(await refusal(createCategory(db, { name: 'pets', icon: 'heart', colour: 'lime' }, [], now))).toEqual({
      problem: 'name-taken',
      count: 0,
    });
  });

  it('renames a category, refusing a name already used', async () => {
    const bills = await everydayCategory('Utilities');
    await updateCategory(db, bills.category.id, { name: 'Household bills', icon: 'zap' }, now);
    expect(await db.categories.get(bills.category.id)).toMatchObject({ name: 'Household bills', icon: 'zap' });
    expect(await refusal(updateCategory(db, bills.category.id, { name: 'dining' }, now))).toMatchObject({ problem: 'name-taken' });
  });

  it('archiving ends the payments still running in it, and Undo starts them again', async () => {
    const bills = await everydayCategory('Utilities');
    const input = {
      ledgerCategoryId: bills.ledgerCategory.id,
      amount: 5000,
      name: 'Rent',
      kind: 'bill' as const,
      every: 'month' as const,
      startDate: '2026-12-01',
      endDate: null,
    };
    const running = await addRecurring(db, input, today, now);
    const ending = await addRecurring(db, { ...input, name: 'Water', endDate: '2027-06-01' }, today, now);
    const ended = await addRecurring(db, { ...input, name: 'Old phone', startDate: '2026-01-01' }, today, now);
    await setRecurringEndDate(db, ended.id, '2026-02-01', now);
    expect((await getCategoryEditView(db, bills.category.id, today))!.payments.map((p) => p.name)).toEqual(['Rent', 'Water']);

    const snapshot = await archiveCategory(db, bills.category.id, today, now);
    expect((await db.categories.get(bills.category.id))!.archived).toBe(true);
    expect((await db.recurring.get(running.id))!.endDate).toBe(today);
    expect((await db.recurring.get(ending.id))!.endDate).toBe(today);
    expect((await db.recurring.get(ended.id))!.endDate).toBe('2026-02-01');
    expect(snapshot.endedPayments).toHaveLength(2);

    await restoreCategory(db, bills.category.id, now, snapshot);
    expect((await db.recurring.get(running.id))!.endDate).toBeNull();
    expect((await db.recurring.get(ending.id))!.endDate).toBe('2027-06-01');
  });

  it('refuses Bill and Subscription as names: they are payment types', async () => {
    for (const name of ['Bills', 'subscription']) {
      expect(await refusal(createCategory(db, { name, icon: 'heart', colour: 'lime' }, [], now))).toMatchObject({
        problem: 'name-reserved',
      });
    }
    const dining = await everydayCategory('Dining');
    expect(await refusal(addSubcategory(db, dining.category.id, 'Bill', now))).toMatchObject({ problem: 'name-reserved' });
    expect(checkName('Billing', [])).toBeNull();
  });

  it('allows Subscriptions as a category name and still checks for duplicates', async () => {
    const subscriptions = await everydayCategory('Subscriptions');
    await updateCategory(db, subscriptions.category.id, { name: 'Plans' }, now);
    await updateCategory(db, subscriptions.category.id, { name: 'Subscriptions' }, now);
    expect((await db.categories.get(subscriptions.category.id))!.name).toBe('Subscriptions');
    expect(checkName(' Subscriptions ', [], 'category')).toBeNull();
    expect(checkName('Subscriptions', ['subscriptions'], 'category')).toBe('name-taken');
    expect(checkName('Subscriptions', [], 'subcategory')).toBe('name-reserved');
    expect(checkName('Subscriptions', [], 'ledger')).toBe('name-reserved');
  });

  it('archives a category with its budget at 0 from this month, and Undo brings the budget back', async () => {
    const dining = await everydayCategory('Dining');
    const ledgerId = dining.ledgerCategory.ledgerId;
    await saveBudgets(db, new Map([[dining.ledgerCategory.id, 20000]]), '2026-01', now);

    await archiveCategory(db, dining.category.id, today, now);
    let budgets = await listLedgerBudgets(db, ledgerId);
    expect(budgetInForce(budgets, dining.ledgerCategory.id, '2026-10')).toBe(20000);
    expect(budgetInForce(budgets, dining.ledgerCategory.id, '2026-11')).toBe(0);
    expect((await getLedgerView(db, ledgerId))!.categories.some((c) => c.category.id === dining.category.id)).toBe(false);
    expect((await getLedgerView(db, ledgerId, { includeArchived: true }))!.categories.some((c) => c.category.id === dining.category.id)).toBe(true);

    await restoreCategory(db, dining.category.id, now);
    budgets = await listLedgerBudgets(db, ledgerId);
    expect(budgetInForce(budgets, dining.ledgerCategory.id, '2026-11')).toBe(20000);

    // A budget set this very month comes back exactly with Undo.
    await saveBudgets(db, new Map([[dining.ledgerCategory.id, 25000]]), '2026-11', now);
    const snapshots = await archiveCategory(db, dining.category.id, today, now);
    await restoreCategory(db, dining.category.id, now, snapshots);
    budgets = await listLedgerBudgets(db, ledgerId);
    expect(budgetInForce(budgets, dining.ledgerCategory.id, '2026-11')).toBe(25000);
    expect(budgetInForce(budgets, dining.ledgerCategory.id, '2026-10')).toBe(20000);
    expect((await db.categories.get(dining.category.id))!.archived).toBe(false);
  });
});

describe('subcategories', () => {
  it('adds, renames, removes, brings back by name and reorders', async () => {
    const charity = (await listCategories(db)).find((c) => c.category.name === 'Charity')!.category;
    const animals = await addSubcategory(db, charity.id, 'Animals', now);
    const health = await addSubcategory(db, charity.id, 'Health', now);
    expect(await refusal(addSubcategory(db, charity.id, 'animals', now))).toMatchObject({ problem: 'name-taken' });

    await renameSubcategory(db, animals.id, 'Animal welfare', now);
    await reorderSubcategories(db, [health.id, animals.id], now);
    let view = (await getCategoryEditView(db, charity.id, today))!;
    expect(view.subcategories.map((s) => s.name)).toEqual(['Health', 'Animal welfare']);

    // Never used, so removing deletes it; the same name again is a new one.
    await removeSubcategory(db, health.id, now);
    view = (await getCategoryEditView(db, charity.id, today))!;
    expect(view.subcategories.map((s) => s.name)).toEqual(['Animal welfare']);
    expect((await addSubcategory(db, charity.id, 'health', now)).id).not.toBe(health.id);
  });
});

describe('ledgers of a category', () => {
  it('adds a new category to the ledgers chosen, at the end, and to another ledger later', async () => {
    const [everyday, life] = await listLedgers(db);
    const pets = await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [everyday!.id], now);
    let view = (await getLedgerView(db, everyday!.id))!;
    expect(view.categories.at(-1)!.category.name).toBe('Pets');

    await addCategoryToLedger(db, pets.id, life!.id, now);
    await addCategoryToLedger(db, pets.id, life!.id, now); // already there: nothing changes
    view = (await getLedgerView(db, life!.id))!;
    expect(view.categories.filter((c) => c.category.name === 'Pets')).toHaveLength(1);
    expect((await getCategoryEditView(db, pets.id, today))!.ledgers.map((l) => l.name)).toEqual(['Everyday', 'Life']);
  });

  it('leaves out an archived ledger, so a category only in it is in no ledger', async () => {
    const travel = (await listLedgers(db)).find((l) => l.name === 'Travel')!;
    await db.ledgers.update(travel.id, { archived: true });
    const list = await listCategories(db);
    const ledgersOf = (name: string) => list.find((c) => c.category.name === name)!.ledgers.map((l) => l.name);
    expect(ledgersOf('Flights')).toEqual([]);
    expect(ledgersOf('Transport')).toEqual(['Everyday']);
  });
});

describe('deleting', () => {
  it('deletes a category never used, with Undo, and refuses one with spending', async () => {
    const [everyday] = await listLedgers(db);
    const pets = await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [everyday!.id], now);
    await addSubcategory(db, pets.id, 'Vet', now);
    const stamp = await deleteCategory(db, pets.id, now);
    expect((await listCategories(db)).some((c) => c.category.id === pets.id)).toBe(false);
    expect((await getLedgerView(db, everyday!.id))!.categories.some((c) => c.category.id === pets.id)).toBe(false);

    await undoDeleteCategory(db, pets.id, stamp, now);
    const back = (await getCategoryEditView(db, pets.id, today))!;
    expect(back.subcategories.map((s) => s.name)).toEqual(['Vet']);
    expect(back.ledgers.map((l) => l.name)).toEqual(['Everyday']);

    const dining = await everydayCategory('Dining');
    await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: null, amount: 500, date: today, note: null }, now);
    expect(await refusal(deleteCategory(db, dining.category.id, now))).toEqual({ problem: 'in-use', count: 1 });
  });

  it('deletes an unused subcategory, but keeps one with expenses out of sight', async () => {
    const dining = await everydayCategory('Dining');
    const [cafes, restaurants] = dining.subcategories;
    await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: cafes!.id, amount: 450, date: today, note: null }, now);
    expect((await removeSubcategory(db, cafes!.id, now))).toBe('archived');
    // Kept for its expenses, so adding the name again brings it back.
    expect((await addSubcategory(db, dining.category.id, 'cafés', now)).id).toBe(cafes!.id);
    expect((await removeSubcategory(db, restaurants!.id, now))).toBe('deleted');
    expect((await db.subcategories.get(restaurants!.id))!.deletedAt).not.toBeNull();
    await restoreSubcategory(db, restaurants!.id, now);
    expect((await db.subcategories.get(restaurants!.id))!.deletedAt).toBeNull();
  });
});

describe('removing a subcategory alongside a payment', () => {
  it('leaves the payment and its expenses unchanged, and Undo restores only the subcategory', async () => {
    const apps = await everydayCategory('Subscriptions');
    const streaming = await addSubcategory(db, apps.category.id, 'Streaming', now);
    const netflix = await addRecurring(db, {
      ledgerCategoryId: apps.ledgerCategory.id, amount: 1099, name: 'Netflix',
      kind: 'subscription', every: 'month', startDate: '2026-11-08', endDate: null,
    }, today, now);
    const paid = (await db.expenses.where('recurringId').equals(netflix.id).toArray())[0]!;
    expect(await removeSubcategory(db, streaming.id, now)).toBe('deleted');
    expect(await db.recurring.get(netflix.id)).toEqual(netflix);
    expect(await db.expenses.get(paid.id)).toEqual(paid);
    expect(paid.subcategoryId).toBeNull();
    await restoreSubcategory(db, streaming.id, now);
    expect(await db.recurring.get(netflix.id)).toEqual(netflix);
    expect((await db.subcategories.get(streaming.id))!.deletedAt).toBeNull();
  });
});
