// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TallyDatabase } from './db.ts';
import { addExpense, deleteExpense } from './expenses.ts';
import { exportExpensesCsv, summariseExpenses } from './export.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { addRecurring } from './recurring.ts';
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

it('exports every live expense with its names, oldest first, and counts them', async () => {
  const [everyday] = await listLedgers(db);
  const view = (await getLedgerView(db, everyday!.id))!;
  const dining = view.categories.find((c) => c.category.name === 'Dining')!;
  const bills = view.categories.find((c) => c.category.name === 'Home & utilities')!;
  const cafes = dining.subcategories.find((s) => s.name === 'Cafés')!;

  await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: cafes.id, amount: 450, date: '2026-11-20', note: 'Flat white' }, now);
  const gone = await addExpense(db, { ledgerCategoryId: dining.ledgerCategory.id, subcategoryId: null, amount: 999, date: '2026-11-21', note: null }, now);
  await deleteExpense(db, gone.id, now);
  await addRecurring(db, { ledgerCategoryId: bills.ledgerCategory.id, subcategoryId: null, amount: 130000, name: 'Rent', kind: 'bill', every: 'month', startDate: '2026-11-01', endDate: null }, '2026-11-28', now);

  const lines = (await exportExpensesCsv(db)).slice(1).split('\r\n');
  expect(lines).toEqual([
    'Date,Ledger,Category,Subcategory,Amount,Note,Repeats',
    '2026-11-01,Everyday,Home & utilities,,1300.00,Rent,Monthly',
    '2026-11-20,Everyday,Dining,Cafés,4.50,Flat white,',
    '',
  ]);
  expect(await summariseExpenses(db)).toEqual({ count: 2, first: '2026-11-01', last: '2026-11-20' });
});
