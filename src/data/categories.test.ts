// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkName } from '../domain/category.ts';
import { budgetInForce } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets } from './budgets.ts';
import {
  addCategoryToLedger,
  addSubcategory,
  archiveCategory,
  CategoryChangeError,
  createCategory,
  getCategoryEditView,
  listCategories,
  listCategoryGroups,
  removeSubcategory,
  renameSubcategory,
  reorderSubcategories,
  restoreCategory,
  updateCategory,
} from './categories.ts';
import { TallyDatabase } from './db.ts';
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
    expect(list.find((c) => c.category.name === 'Charity')!.subcategoryCount).toBe(0);
  });

  it('creates a category at the end of the list, refusing a name already used', async () => {
    const created = await createCategory(db, { name: ' Pets ', icon: 'heart', colour: 'lime' }, [], now);
    expect(created).toMatchObject({ name: 'Pets', recurring: null });
    const list = await listCategories(db);
    expect(list.at(-1)!.category.id).toBe(created.id);
    expect(await refusal(createCategory(db, { name: 'pets', icon: 'heart', colour: 'lime' }, [], now))).toEqual({
      problem: 'name-taken',
      count: 0,
    });
  });

  it('renames a category, refusing a name already used', async () => {
    const bills = await everydayCategory('Bills');
    await updateCategory(db, bills.category.id, { name: 'Household bills', icon: 'zap' }, now);
    expect(await db.categories.get(bills.category.id)).toMatchObject({ name: 'Household bills', icon: 'zap', recurring: 'bill' });
    expect(await refusal(updateCategory(db, bills.category.id, { name: 'dining' }, now))).toMatchObject({ problem: 'name-taken' });
  });

  it("won't archive a category while a recurring payment runs in it", async () => {
    const bills = await everydayCategory('Bills');
    const rule = await addRecurring(
      db,
      { ledgerCategoryId: bills.ledgerCategory.id, subcategoryId: null, amount: 5000, note: null, every: 'month', startDate: '2026-12-01', endDate: null },
      today,
      now,
    );
    expect(await refusal(archiveCategory(db, bills.category.id, today, now))).toEqual({ problem: 'recurring-running', count: 1 });
    expect((await getCategoryEditView(db, bills.category.id, today))!.runningRecurring).toBe(1);

    // Once it has ended, archiving is allowed.
    await setRecurringEndDate(db, rule.id, '2026-11-01', now);
    await archiveCategory(db, bills.category.id, today, now);
    expect((await db.categories.get(bills.category.id))!.archived).toBe(true);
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

    // Removing keeps the row; adding the same name again brings it back.
    await removeSubcategory(db, health.id, now);
    view = (await getCategoryEditView(db, charity.id, today))!;
    expect(view.subcategories.map((s) => s.name)).toEqual(['Animal welfare']);
    const back = await addSubcategory(db, charity.id, 'health', now);
    expect(back.id).toBe(health.id);
    expect(back.name).toBe('health');
  });
});

describe('listCategoryGroups', () => {
  it('groups categories by ledger in each ledger’s order, with shared ones in each and new ones apart', async () => {
    await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [], now);
    const { groups, archived } = await listCategoryGroups(db);
    expect(groups.map((g) => g.ledger?.name ?? null)).toEqual(['Everyday', 'Life', 'Shopping', 'Travel', null]);
    expect(groups[0]!.items.map((i) => i.category.name)).toEqual([
      'Bills',
      'Subscriptions',
      'Dining',
      'Food on the go',
      'Groceries',
      'Transport',
      'Entertainment',
    ]);
    expect(groups[3]!.items.some((i) => i.category.name === 'Transport')).toBe(true);
    expect(groups[4]!.items.map((i) => i.category.name)).toEqual(['Pets']);
    expect(archived).toEqual([]);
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

  it('moves a category only in an archived ledger to "In no ledger", and drops an archived ledger from the groups', async () => {
    const ledgers = await listLedgers(db);
    const travel = ledgers.find((l) => l.name === 'Travel')!;
    await db.ledgers.update(travel.id, { archived: true });
    const { groups } = await listCategoryGroups(db);
    expect(groups.map((g) => g.ledger?.name ?? null)).toEqual(['Everyday', 'Life', 'Shopping', null]);
    // Flights was only in Travel; Transport is still in Everyday.
    expect(groups.at(-1)!.items.map((i) => i.category.name)).toEqual(
      expect.arrayContaining(['Flights', 'Accommodation', 'Visa and documents', 'Food and drink', 'Shopping']),
    );
    expect(groups.at(-1)!.items.some((i) => i.category.name === 'Transport')).toBe(false);
  });
});
