import { describe, expect, it } from 'vitest';
import {
  budgetInForce,
  ledgerBudget,
  nextPeriodKey,
  previousPeriodKey,
  spentByCategory,
  periodKey,
  planBudgetSave,
  progress,
  type Budget,
} from './budget.ts';

const sync = { ownerId: null, updatedAt: '2026-11-28T09:30:00.000Z', deletedAt: null };
const budget = (id: string, ledgerCategoryId: string, startsFrom: string, amount: number, deletedAt: string | null = null): Budget => ({
  id,
  ledgerCategoryId,
  startsFrom,
  amount,
  ...sync,
  deletedAt,
});

describe('period keys', () => {
  it('names months and years', () => {
    expect(periodKey('month', '2026-11-28')).toBe('2026-11');
    expect(periodKey('year', '2026-11-28')).toBe('2026');
  });

  it('moves to the previous period', () => {
    expect(previousPeriodKey('month', '2026-11')).toBe('2026-10');
    expect(previousPeriodKey('month', '2027-01')).toBe('2026-12');
    expect(previousPeriodKey('year', '2026')).toBe('2025');
  });

  it('adds up spending per category', () => {
    const totals = spentByCategory([
      { ledgerCategoryId: 'dining', amount: 1200 },
      { ledgerCategoryId: 'travel', amount: 500 },
      { ledgerCategoryId: 'dining', amount: 300 },
    ]);
    expect(Object.fromEntries(totals)).toEqual({ dining: 1500, travel: 500 });
  });

  it('moves to the next period', () => {
    expect(nextPeriodKey('month', '2026-11')).toBe('2026-12');
    expect(nextPeriodKey('month', '2026-12')).toBe('2027-01');
    expect(nextPeriodKey('year', '2026')).toBe('2027');
  });
});

describe('budgetInForce', () => {
  const budgets = [
    budget('a', 'dining', '2026-01', 20000),
    budget('b', 'dining', '2026-07', 25000),
    budget('c', 'dining', '2026-09', 30000, '2026-09-02T00:00:00.000Z'),
    budget('d', 'travel', '2026-12', 5000),
  ];

  it('uses the latest budget that started on or before the period', () => {
    expect(budgetInForce(budgets, 'dining', '2026-03')).toBe(20000);
    expect(budgetInForce(budgets, 'dining', '2026-07')).toBe(25000);
    expect(budgetInForce(budgets, 'dining', '2026-11')).toBe(25000); // the deleted one is ignored
  });

  it('is 0 before any budget and for other categories', () => {
    expect(budgetInForce(budgets, 'dining', '2025-12')).toBe(0);
    expect(budgetInForce(budgets, 'travel', '2026-11')).toBe(0);
    expect(budgetInForce(budgets, 'groceries', '2026-11')).toBe(0);
  });

  it('adds up a ledger', () => {
    const { total, byCategory } = ledgerBudget(budgets, ['dining', 'travel', 'groceries'], '2026-12');
    expect(total).toBe(30000);
    expect(Object.fromEntries(byCategory)).toEqual({ dining: 25000, travel: 5000, groceries: 0 });
  });
});

describe('progress', () => {
  it('matches the home mock-up: £227.61 left with 3 days to go is £75.87 a day', () => {
    const p = progress('month', '2026-11', 185000, 162239, '2026-11-28');
    expect(p).toMatchObject({ left: 22761, daysLeft: 3, perDay: 7587, pace: 'on-track' });
    expect(p.elapsedShare).toBeCloseTo(28 / 30);
  });

  it('is above pace when spending runs ahead of the month', () => {
    expect(progress('month', '2026-11', 100000, 60000, '2026-11-10').pace).toBe('above-pace');
  });

  it('is over budget past the budget, with nothing left per day', () => {
    expect(progress('month', '2026-11', 100000, 106420, '2026-11-28')).toMatchObject({ left: -6420, pace: 'over', perDay: 0 });
  });

  it('counts today, so spending on the 1st is not above pace', () => {
    expect(progress('month', '2026-11', 300000, 9000, '2026-11-01').pace).toBe('on-track');
  });

  it('treats past periods as fully gone and gives no daily amount', () => {
    expect(progress('month', '2026-10', 100000, 90000, '2026-11-28')).toMatchObject({ elapsedShare: 1, daysLeft: 0, perDay: null, pace: 'on-track' });
  });

  it('works over a year', () => {
    const p = progress('year', '2026', 365000, 100000, '2026-04-10'); // day 100 of 365
    expect(p.elapsedShare).toBeCloseTo(100 / 365);
    expect(p).toMatchObject({ daysLeft: 266, pace: 'on-track' });
  });
});

describe('planBudgetSave', () => {
  let next = 0;
  const make = (ledgerCategoryId: string, amount: number) => budget(`new-${++next}`, ledgerCategoryId, '2026-11', amount);

  it('adds rows only for categories whose budget changes', () => {
    const existing = [budget('a', 'dining', '2026-01', 20000), budget('b', 'groceries', '2026-01', 15000)];
    const changes = planBudgetSave(existing, new Map([['dining', 25000], ['groceries', 15000], ['transport', 8000]]), '2026-11', make);
    expect(changes.map((c) => (c.type === 'put' ? [c.budget.ledgerCategoryId, c.budget.amount, c.budget.startsFrom] : c))).toEqual([
      ['dining', 25000, '2026-11'],
      ['transport', 8000, '2026-11'],
    ]);
  });

  it('updates a budget saved for the same period and removes later plans', () => {
    const existing = [
      budget('a', 'dining', '2026-01', 20000),
      budget('b', 'dining', '2026-11', 22000),
      budget('c', 'dining', '2026-12', 30000),
    ];
    expect(planBudgetSave(existing, new Map([['dining', 24000]]), '2026-11', make)).toEqual([
      { type: 'delete', id: 'c' },
      { type: 'put', budget: { ...existing[1], amount: 24000 } },
    ]);
  });

  it('removes a same-period row that goes back to the earlier amount', () => {
    const existing = [budget('a', 'dining', '2026-01', 20000), budget('b', 'dining', '2026-11', 22000)];
    expect(planBudgetSave(existing, new Map([['dining', 20000]]), '2026-11', make)).toEqual([{ type: 'delete', id: 'b' }]);
  });

  it('saves 0 to end a budget', () => {
    const existing = [budget('a', 'dining', '2026-01', 20000)];
    const [change] = planBudgetSave(existing, new Map([['dining', 0]]), '2026-12', make);
    expect(change).toMatchObject({ type: 'put', budget: { ledgerCategoryId: 'dining', amount: 0 } });
  });
});
