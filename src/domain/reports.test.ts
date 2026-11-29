import { describe, expect, it } from 'vitest';
import { ledgerBudget, type Budget } from './budget.ts';
import {
  categoryRows,
  categoryTotals,
  monthlyYear,
  monthsSoFar,
  runningTotals,
  spentByMonth,
  yearlyYear,
} from './reports.ts';

/** A total that adds up the categories, as a ledger with the Add up switch on has. */
const sum = (budgets: readonly Budget[], ids: readonly string[]) => (key: string) => ledgerBudget(budgets, ids, key).total;

const spend = (ledgerCategoryId: string, amount: number, date: string) => ({ ledgerCategoryId, amount, date });
const budget = (ledgerCategoryId: string, startsFrom: string, amount: number): Budget => ({
  id: `${ledgerCategoryId}/${startsFrom}`,
  ledgerCategoryId,
  startsFrom,
  amount,
  ownerId: null,
  updatedAt: '2026-01-01T00:00:00Z',
  deletedAt: null,
});
const pounds = (p: number) => `£${(p / 100).toLocaleString('en-GB')}`;

describe('months so far', () => {
  it('counts the months that have started', () => {
    expect(monthsSoFar('2026', '2026-03-10')).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(monthsSoFar('2025', '2026-03-10')).toHaveLength(12);
    expect(monthsSoFar('2027', '2026-03-10')).toEqual([]);
  });
});

describe('monthlyYear', () => {
  const expenses = [
    spend('dining', 30000, '2026-01-10'),
    spend('bills', 100000, '2026-01-01'),
    spend('dining', 20000, '2026-02-03'),
    spend('bills', 100000, '2026-02-01'),
    spend('dining', 10000, '2026-03-12'),
    spend('dining', 5000, '2025-12-30'),
  ];
  const budgets = [budget('dining', '2026-01', 25000), budget('bills', '2026-01', 100000), budget('dining', '2026-03', 30000)];

  it('compares the months so far with each month\'s budget', () => {
    const year = monthlyYear(expenses, sum(budgets, ['dining', 'bills']), '2026', '2026-03-20', pounds);
    expect(year).toMatchObject({ spent: 260000, budgetSoFar: 380000, under: 120000, averagePerMonth: 86667 });
    expect(year.months.slice(0, 3).map((m) => [m.spent, m.budget, m.over])).toEqual([
      [130000, 125000, true],
      [120000, 125000, false],
      [10000, 130000, false],
    ]);
    expect(year.overMonths).toEqual(['Jan']);
    expect(year.budgetSteps).toBe('£1,250, then £1,300 from Mar');
    expect(year.months[11]).toMatchObject({ started: false, spent: 0 });
  });

  it('has no budget steps without budgets', () => {
    expect(monthlyYear(expenses, sum([], ['dining']), '2026', '2026-03-20', pounds).budgetSteps).toBeNull();
  });
});

describe('totals', () => {
  it('runs a total through the months so far', () => {
    const byMonth = spentByMonth([spend('a', 100, '2026-01-02'), spend('a', 300, '2026-03-02')], '2026');
    expect(runningTotals(byMonth, '2026', '2026-04-01')).toEqual([100, 100, 400, 400]);
  });

  it('ranks categories with their share', () => {
    expect(categoryTotals([spend('a', 100, '2026-01-02'), spend('b', 300, '2026-01-03'), spend('a', 100, '2026-02-02')])).toEqual([
      { ledgerCategoryId: 'b', spent: 300, percent: 60 },
      { ledgerCategoryId: 'a', spent: 200, percent: 40 },
    ]);
  });
});

describe('yearlyYear', () => {
  const expenses = [
    spend('clothes', 6000, '2026-01-05'),
    spend('tech', 4000, '2026-03-02'),
    spend('clothes', 33000, '2026-03-20'),
    spend('tech', 1000, '2025-12-31'),
  ];
  const budgets = [budget('clothes', '2026', 80000), budget('tech', '2025', 20000)];

  it('adds up the year against its yearly budget, with the running total and biggest month', () => {
    const year = yearlyYear(expenses, sum(budgets, ['clothes', 'tech']), '2026', '2026-04-10');
    expect(year).toMatchObject({ spent: 43000, budget: 100000, running: [6000, 6000, 43000, 43000] });
    expect(year.biggest).toEqual({ month: '2026-03', spent: 37000 });
    expect(year.months.filter((m) => m.started)).toHaveLength(4);
  });

  it('has no biggest month and no budget when there is nothing', () => {
    const year = yearlyYear([], sum([], ['clothes']), '2026', '2026-04-10');
    expect(year).toMatchObject({ spent: 0, budget: 0, biggest: null });
  });
});

describe('categoryRows', () => {
  it('lists every category, biggest first, keeping the ledger order for ties', () => {
    const rows = categoryRows(
      [spend('home', 38000, '2026-02-01'), spend('clothes', 64000, '2026-03-01'), spend('elsewhere', 999, '2026-03-01')],
      [budget('clothes', '2026', 80000)],
      ['tech', 'clothes', 'fitness', 'home'],
      '2026',
    );
    expect(rows.map((r) => [r.ledgerCategoryId, r.spent, r.budget, r.percent])).toEqual([
      ['clothes', 64000, 80000, 63],
      ['home', 38000, 0, 37],
      ['tech', 0, 0, 0],
      ['fitness', 0, 0, 0],
    ]);
  });
});

describe('budget steps', () => {
  it('leaves out an empty start and names a gap', () => {
    const budgets = [budget('dining', '2026-06', 14000), budget('dining', '2026-09', 0), budget('dining', '2026-11', 20000)];
    expect(monthlyYear([], sum(budgets, ['dining']), '2026', '2026-12-01', pounds).budgetSteps).toBe(
      '£140 from Jun, then none from Sep, then £200 from Nov',
    );
    expect(monthlyYear([], sum([], ['dining']), '2026', '2026-12-01', pounds).budgetSteps).toBeNull();
  });
});
