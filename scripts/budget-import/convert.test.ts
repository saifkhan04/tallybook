import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '../../src/domain/backup.ts';
import { dueDates, recurringExpenseId } from '../../src/domain/recurring.ts';
import { convertBudget, dateIn, toPence } from './convert.ts';
import { mapCategory } from './mapping.ts';
import { makeXlsx, type TestCell } from './testWorkbook.ts';
import { readXlsx } from './xlsx.ts';

// Made-up sample data in the shape of Budget's portable export. Never real data.
const now = new Date('2026-11-28T10:00:00Z');
const RECORD_HEADER = [
  'source_uid', 'record_type', 'ledger_name', 'category_name', 'subcategory_name', 'occurred_at_utc', 'timezone',
  'original_currency', 'original_amount', 'note', 'booking_id', 'is_income', 'ignore', 'ignore_from_expend',
];
type RecordInput = { id: string; ledger: string; category: string; sub?: string | null; at: string; amount: number; note?: string; booking?: string; type?: string };
const record = (r: RecordInput): TestCell[] => [
  r.id, r.type ?? 'expense', r.ledger, r.category, r.sub ?? null, r.at, 'Europe/London', 'GBP', r.amount, r.note ?? null,
  r.booking ?? null, r.type === 'income', false, false,
];

function sampleExport(records: RecordInput[], options: { exportedAt?: string } = {}) {
  return readXlsx(
    makeXlsx({
      _Manifest: [
        ['key', 'value'],
        ['format_id', 'com.budget.portable-xlsx'],
        ['timezone', 'Europe/London'],
        ['base_currency', 'GBP'],
        ['exported_at_utc', options.exportedAt ?? '2026-11-28T01:00:00.000Z'],
      ],
      Records: [RECORD_HEADER, ...records.map(record)],
      SubscriptionModels: [
        ['source_uid', 'name', 'Cycle', 'payment_date_utc', 'end_date_utc', 'amount'],
        ['sub-1', 'Claude', 'Monthly', '2026-09-01T00:30:00.000Z', null, 18],
      ],
      SubscriptionRecords: [
        ['source_uid', 'subscription_id', 'occurred_at_utc', 'amount', 'note'],
        ['sp-1', 'sub-1', '2026-09-01T00:30:00.000Z', 18, null],
        ['sp-2', 'sub-1', '2026-10-01T00:30:00.000Z', 18, null],
        ['sp-3', 'sub-1', '2026-11-01T00:30:00.000Z', 18, null],
      ],
    }),
  );
}

const SAMPLE: RecordInput[] = [
  { id: 'r1', ledger: 'Everyday', category: 'Eating Out', sub: 'Quick Eats', at: '2026-09-30T23:00:00.000Z', amount: 9.629999999999999, note: '  Meal deal ' },
  { id: 'r2', ledger: 'Shopping ', category: 'Self Care', sub: 'Cleaning ', at: '2026-10-10T12:00:00.000Z', amount: 12 },
  { id: 'r3', ledger: 'Shopping ', category: 'Gifts', sub: 'General', at: '2026-10-11T12:00:00.000Z', amount: 25 },
  { id: 'r4', ledger: 'Travel', category: 'Food & Drink', sub: 'Bar', at: '2026-07-04T19:00:00.000Z', amount: 7.5 },
  { id: 'r5', ledger: 'Travel', category: ' Visa', at: '2026-06-01T09:00:00.000Z', amount: 100 },
  { id: 'i1', ledger: 'Everyday', category: 'Salary', sub: 'Salary', at: '2026-11-01T00:22:00.000Z', amount: 2000, type: 'income', booking: 'b-salary' },
  // Rent on the 1st, with no payment in October and a rise in November.
  { id: 'b1', ledger: 'Everyday', category: 'Home Bills', sub: 'Rent', at: '2026-08-01T00:47:00.000Z', amount: 900, booking: 'b-rent' },
  { id: 'b2', ledger: 'Everyday', category: 'Home Bills', sub: 'Rent', at: '2026-09-01T00:47:00.000Z', amount: 900, booking: 'b-rent' },
  { id: 'b3', ledger: 'Everyday', category: 'Home Bills', sub: 'Rent', at: '2026-11-02T09:00:00.000Z', amount: 950, booking: 'b-rent' },
];

describe('convertBudget', () => {
  it('maps records to Tally ledgers, categories, London dates and pence', async () => {
    const { backup, report } = await convertBudget(sampleExport(SAMPLE), now);
    expect(report.problems).toEqual([]);
    const { tables } = backup;
    const ledgerOf = (lcId: string) => {
      const lc = tables.ledgerCategories.find((l) => l.id === lcId)!;
      return [tables.ledgers.find((l) => l.id === lc.ledgerId)!.name, tables.categories.find((c) => c.id === lc.categoryId)!.name];
    };
    const plain = tables.expenses
      .filter((e) => e.recurringId === null)
      .map((e) => [...ledgerOf(e.ledgerCategoryId), tables.subcategories.find((s) => s.id === e.subcategoryId)?.name ?? null, e.date, e.amount, e.note])
      .sort((a, b) => String(a[3]).localeCompare(String(b[3])));
    expect(plain).toEqual([
      ['Travel', 'Visa and documents', null, '2026-06-01', 10000, null],
      ['Travel', 'Food and drink', null, '2026-07-04', 750, null],
      ['Everyday', 'Food on the go', 'Quick bites', '2026-10-01', 963, 'Meal deal'],
      ['Shopping', 'Home', 'Cleaning and laundry', '2026-10-10', 1200, null],
      ['Giving', 'Partner', 'Other', '2026-10-11', 2500, null],
    ]);
    expect(report.skippedIncome).toBe(1);
    expect(backup).toMatchObject({ format: 'tally-backup', schemaVersion: CURRENT_SCHEMA_VERSION });
    expect(tables.ledgers.map((l) => l.name)).toEqual(['Everyday', 'Giving', 'Shopping', 'Travel']);
  });

  it('turns bills and subscriptions into recurring payments the catch-up will not repeat', async () => {
    const { backup, report } = await convertBudget(sampleExport(SAMPLE), now);
    const { recurring, expenses } = backup.tables;
    expect(recurring.map((r) => [r.kind, r.amount, r.every, r.startDate, r.endDate])).toEqual([
      ['bill', 95000, 'month', '2026-08-01', null],
      ['subscription', 1800, 'month', '2026-09-01', null],
    ]);
    // Each payment has its own name; subscriptions go to Subscriptions with no subcategory.
    expect(recurring.map((r) => r.name)).toEqual(['Rent', expect.any(String)]);
    const apps = backup.tables.categories.find((c) => c.name === 'Subscriptions')!;
    // The app's built-in Subscriptions, made for the first subscription as the app makes it.
    expect(apps).toMatchObject({ builtIn: 'subscriptions', icon: 'repeat', colour: 'violet' });
    expect(backup.tables.categories.filter((c) => c.builtIn)).toHaveLength(1);
    expect(backup.tables.subcategories.some((s) => s.categoryId === apps.id)).toBe(false);
    const appsPlacements = new Set(backup.tables.ledgerCategories.filter((lc) => lc.categoryId === apps.id).map((lc) => lc.id));
    expect(appsPlacements.has(recurring[1]!.ledgerCategoryId)).toBe(true);
    expect(recurring.every((r) => !('subcategoryId' in r))).toBe(true);
    expect(expenses.filter((e) => e.recurringId !== null).every((e) => e.subcategoryId === null)).toBe(true);
    // Lists show the payment's name as the title, so its past payments only keep notes of their own.
    expect(recurring.every((r) => r.note === null)).toBe(true);
    expect(expenses.filter((e) => e.recurringId === recurring[1]!.id).every((e) => e.note !== recurring[1]!.name)).toBe(true);
    // Every due date up to today has a row, so the catch-up adds nothing.
    const ids = new Set(expenses.map((e) => e.id));
    for (const r of recurring) {
      for (const date of dueDates(r, '2026-11-28')) expect(ids.has(recurringExpenseId(r.id, date))).toBe(true);
    }
    // The payment made on 2 November counts as November's, on its real date.
    const rent = recurring[0]!;
    expect(expenses.find((e) => e.id === recurringExpenseId(rent.id, '2026-11-01'))).toMatchObject({ date: '2026-11-02', amount: 95000 });
    // October had no payment: kept as a deleted placeholder, not counted.
    expect(expenses.find((e) => e.id === recurringExpenseId(rent.id, '2026-10-01'))?.deletedAt).not.toBeNull();
    expect(report.series[0]).toMatchObject({ name: 'Utilities > Rent', payments: 3, missedMonths: ['2026-10-01'] });
    expect(report.ledgers.find((l) => l.ledger === 'Everyday')).toEqual({ ledger: 'Everyday', expenses: 7, total: 963 + 275000 + 5400 });
  });

  it('renames payments from the names file and drops notes that only repeat the name', async () => {
    const withNotes = SAMPLE.map((r) => (r.id === 'b2' ? { ...r, note: ' rent ' } : r.id === 'b3' ? { ...r, note: 'Flat rent' } : r));
    const { backup, report } = await convertBudget(sampleExport(withNotes), now, [], [
      { from: 'Rent', amount: 99999, to: 'Not this one' },
      { from: 'rent', amount: 95000, to: 'Flat rent' },
    ]);
    const rent = backup.tables.recurring.find((r) => r.kind === 'bill')!;
    expect(rent.name).toBe('Flat rent');
    expect(report.series[0]!.name).toBe('Utilities > Flat rent');
    // "rent" repeated the old name and "Flat rent" the new one, so neither stays as a note.
    const notes = backup.tables.expenses.filter((e) => e.recurringId === rent.id && e.deletedAt === null).map((e) => e.note);
    expect(notes).toEqual([null, null, null]);
  });

  it('ends a bill series that stopped before last month', async () => {
    const stopped = SAMPLE.filter((r) => r.booking === 'b-rent').map((r) => ({ ...r, at: r.at.replace('2026-11-02T09', '2026-09-02T09').replace('-08-', '-07-') }));
    const { backup } = await convertBudget(sampleExport(stopped.slice(0, 2)), now);
    expect(backup.tables.recurring[0]).toMatchObject({ startDate: '2026-07-01', endDate: '2026-09-01' });
  });

  it('gives the same IDs every time, so re-running changes nothing', async () => {
    const first = await convertBudget(sampleExport(SAMPLE), now);
    const second = await convertBudget(sampleExport(SAMPLE), new Date('2026-11-29T10:00:00Z'));
    const ids = (c: typeof first) => c.backup.tables.expenses.map((e) => e.id).sort();
    expect(ids(second)).toEqual(ids(first));
    expect(second.backup.tables.recurring.map((r) => r.id)).toEqual(first.backup.tables.recurring.map((r) => r.id));
  });

  it('adds starting budgets per category, from a month or a year', async () => {
    const { backup, report } = await convertBudget(sampleExport(SAMPLE), now, [
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-01', amount: 30000 },
      { ledger: 'Everyday', category: 'Bills', startsFrom: '2026-01', amount: 100000 },
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-08', amount: 25000 },
      { ledger: 'Giving', category: 'Partner', startsFrom: '2026', amount: 120000 },
    ]);
    expect(report.problems).toEqual([]);
    expect(backup.tables.budgets).toHaveLength(4);
    const withSubscriptions = await convertBudget(sampleExport(SAMPLE), now, [
      { ledger: 'Giving', category: 'Apps & services', startsFrom: '2026', amount: 24000 },
    ]);
    // A budget for subscriptions places the built-in Subscriptions in that ledger.
    expect(withSubscriptions.report.problems).toEqual([]);
    expect(withSubscriptions.backup.tables.budgets).toHaveLength(1);
    expect(report.budgets).toEqual([
      { ledger: 'Everyday', startsFrom: '2026-01', total: 130000 },
      { ledger: 'Everyday', startsFrom: '2026-08', total: 25000 },
      { ledger: 'Giving', startsFrom: '2026', total: 120000 },
    ]);
  });

  it('gives each budgeted ledger a total that adds up its categories', async () => {
    const { backup } = await convertBudget(sampleExport(SAMPLE), now, [
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-08', amount: 25000 },
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-01', amount: 30000 },
      { ledger: 'Giving', category: 'Partner', startsFrom: '2026', amount: 0 },
      { ledger: 'Travel', category: 'Flights', startsFrom: '2027', amount: 200000 },
    ]);
    const ledgerName = new Map(backup.tables.ledgers.map((l) => [l.id, l.name]));
    const totals = backup.tables.ledgerBudgets.map((t) => ({
      ledger: ledgerName.get(t.ledgerId),
      startsFrom: t.startsFrom,
      amount: t.amount,
      auto: t.auto,
    }));
    // One total per ledger, from its first budget; a ledger with only zero budgets gets none.
    expect(totals).toHaveLength(2);
    expect(totals).toEqual(
      expect.arrayContaining([
        { ledger: 'Everyday', startsFrom: '2026-01', amount: 30000, auto: true },
        { ledger: 'Travel', startsFrom: '2027', amount: 200000, auto: true },
      ]),
    );
    const none = await convertBudget(sampleExport(SAMPLE), now);
    expect(none.backup.tables.ledgerBudgets).toEqual([]);
  });

  it('uses a ledger total from the budgets file, below what its categories add up to', async () => {
    const { backup, report } = await convertBudget(
      sampleExport(SAMPLE),
      now,
      [
        { ledger: 'Shopping', category: 'Clothes', startsFrom: '2027', amount: 120000 },
        { ledger: 'Shopping', category: 'Electronics', startsFrom: '2027', amount: 100000 },
        { ledger: 'Giving', category: 'Partner', startsFrom: '2026', amount: 70000 },
      ],
      [],
      [
        { ledger: 'Shopping', startsFrom: '2026', amount: 580000 },
        { ledger: 'Shopping', startsFrom: '2027', amount: 150000 },
      ],
    );
    expect(report.problems).toEqual([]);
    const ledgerName = new Map(backup.tables.ledgers.map((l) => [l.id, l.name]));
    const totals = backup.tables.ledgerBudgets.map((t) => [ledgerName.get(t.ledgerId), t.startsFrom, t.amount, t.auto]);
    // Shopping keeps its own totals; Giving, with none given, adds up its categories.
    expect(totals).toEqual(
      expect.arrayContaining([
        ['Shopping', '2026', 580000, false],
        ['Shopping', '2027', 150000, false],
        ['Giving', '2026', 70000, true],
      ]),
    );
    expect(totals).toHaveLength(3);
    expect(report.budgets).toContainEqual({ ledger: 'Shopping', startsFrom: '2027', total: 220000, own: 150000 });
  });

  it('reports totals for unknown ledgers, the wrong kind of period or given twice', async () => {
    const { report } = await convertBudget(sampleExport([]), now, [], [], [
      { ledger: 'Holidays', startsFrom: '2026', amount: 100 },
      { ledger: 'Travel', startsFrom: '2026-01', amount: 100 },
      { ledger: 'Travel', startsFrom: '2026', amount: 100 },
      { ledger: 'Travel', startsFrom: '2026', amount: 200 },
    ]);
    expect(report.problems).toEqual([
      'Total for Holidays: no such ledger.',
      'Total for Travel: "2026-01" isn\'t a year.',
      'Total for Travel from 2026 is given twice.',
    ]);
  });

  it('reports budgets for unknown categories or the wrong kind of period', async () => {
    const { report } = await convertBudget(sampleExport([]), now, [
      { ledger: 'Giving', category: 'Dining', startsFrom: '2026', amount: 100 },
      { ledger: 'Travel', category: 'Flights', startsFrom: '2026-01', amount: 100 },
    ]);
    expect(report.problems).toEqual([
      'Budget for Giving > Dining: no such category in that ledger.',
      'Budget for Travel > Flights: "2026-01" isn\'t a year.',
    ]);
  });

  it('reports what it cannot map instead of guessing', async () => {
    const { report } = await convertBudget(
      sampleExport([{ id: 'x1', ledger: 'Everyday', category: 'Pets', sub: 'Food', at: '2026-10-01T10:00:00.000Z', amount: 5 }]),
      now,
    );
    expect(report.problems).toEqual(['No mapping for Everyday > Pets > Food.']);
  });

  it('refuses a file that is not a Budget export', async () => {
    const sheets = readXlsx(makeXlsx({ _Manifest: [['key', 'value'], ['format_id', 'something-else']] }));
    await expect(convertBudget(sheets, now)).rejects.toThrow(/portable .xlsx export/);
  });
});

describe('helpers', () => {
  it('reads dates in the export time zone', () => {
    expect(dateIn('2026-09-30T23:00:00.000Z', 'Europe/London')).toBe('2026-10-01'); // summer time
    expect(dateIn('2026-12-31T23:30:00.000Z', 'Europe/London')).toBe('2026-12-31'); // winter time
  });

  it('rounds float pounds to pence', () => {
    expect(toPence(9.629999999999999)).toBe(963);
    expect(toPence(1553.39)).toBe(155339);
  });

  it('maps with trimmed names and wildcards', () => {
    expect(mapCategory('Shopping ', 'Sports', 'Equipment ')).toEqual({ ledger: 'Shopping', category: 'Fitness', subcategory: 'Equipment' });
    expect(mapCategory('Travel', 'Food & Drink', 'Anything')).toEqual({ ledger: 'Travel', category: 'Food and drink', subcategory: null });
    expect(mapCategory('Everyday', 'Groceries', null)).toEqual({ ledger: 'Everyday', category: 'Groceries', subcategory: null });
    expect(mapCategory('Everyday', 'Unknown', null)).toBeUndefined();
  });
});
