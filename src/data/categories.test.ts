// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkName } from '../domain/category.ts';
import { budgetInForce } from '../domain/budget.ts';
import { listLedgerBudgets, saveBudgets } from './budgets.ts';
import {
  addSubcategory,
  archiveCategory,
  CategoryChangeError,
  createCategory,
  getCategoryEditView,
  listCategories,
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
    const created = await createCategory(db, { name: ' Pets ', icon: 'heart', colour: 'lime', recurring: null }, now);
    expect(created.name).toBe('Pets');
    const list = await listCategories(db);
    expect(list.at(-1)!.category.id).toBe(created.id);
    expect(await refusal(createCategory(db, { name: 'pets', icon: 'heart', colour: 'lime', recurring: null }, now))).toEqual({
      problem: 'name-taken',
      count: 0,
    });
  });

  it('switches a category between bill and subscription, and its recurring payments follow', async () => {
    const bills = await everydayCategory('Bills');
    await addRecurring(
      db,
      { ledgerCategoryId: bills.ledgerCategory.id, subcategoryId: null, amount: 5000, note: 'Gym', every: 'month', startDate: '2026-12-01', endDate: null },
      today,
      now,
    );
    await updateCategory(db, bills.category.id, { recurring: 'subscription', name: 'Memberships' }, today, now);
    expect((await db.recurring.toArray()).map((r) => r.kind)).toEqual(['subscription']);
    expect((await db.categories.get(bills.category.id))!.name).toBe('Memberships');
  });

  it("won't stop a category repeating, or archive it, while a recurring payment runs", async () => {
    const bills = await everydayCategory('Bills');
    const rule = await addRecurring(
      db,
      { ledgerCategoryId: bills.ledgerCategory.id, subcategoryId: null, amount: 5000, note: null, every: 'month', startDate: '2026-12-01', endDate: null },
      today,
      now,
    );
    expect(await refusal(updateCategory(db, bills.category.id, { recurring: null }, today, now))).toEqual({
      problem: 'recurring-running',
      count: 1,
    });
    expect(await refusal(archiveCategory(db, bills.category.id, today, now))).toMatchObject({ problem: 'recurring-running' });

    // Once it has ended, both are allowed.
    await setRecurringEndDate(db, rule.id, '2026-11-01', now);
    await updateCategory(db, bills.category.id, { recurring: null }, today, now);
    expect((await getCategoryEditView(db, bills.category.id, today))!.runningRecurring).toBe(0);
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
