import { describe, expect, it } from 'vitest';
import { categoryBreakdown } from './categoryBreakdown.ts';
import type { Recurring } from './recurring.ts';

const payment = (id: string, name: string, kind: Recurring['kind'] = 'subscription', every: Recurring['every'] = 'month') => ({ id, name, kind, every });
const expense = (id: string, amount: number, subcategoryId: string | null = null, recurringId: string | null = null) => ({ id, amount, subcategoryId, recurringId, deletedAt: null });

describe('categoryBreakdown', () => {
  const payments = [payment('pass', 'Cinema pass', 'bill'), payment('spotify', 'Spotify'), payment('netflix', 'Netflix')];
  const subcategories = [{ id: 'cinema', name: 'Cinema', archived: true }, { id: 'events', name: 'Events', deletedAt: '2026-11-29' }];
  const expenses = [
    expense('c1', 1200, 'cinema'), expense('c2', 1200, 'cinema'), expense('e1', 1800, 'events'),
    expense('p1', 1699, null, 'pass'), expense('s1', 1199, null, 'spotify'), expense('n1', 1099, null, 'netflix'), expense('other', 500),
  ];

  it('mixes subcategories and individual payments, biggest first, with shares of the actual total', () => {
    const { items } = categoryBreakdown(expenses, subcategories, payments);
    expect(items.map((s) => [s.name, s.spent, s.percent, s.detail])).toEqual([
      ['Cinema', 2400, 28, 'Subcategory · 2 expenses'],
      ['Events', 1800, 21, 'Subcategory · 1 expense'],
      ['Cinema pass', 1699, 20, 'Bill · every month'],
      ['Spotify', 1199, 14, 'Subscription · every month'],
      ['Netflix', 1099, 13, 'Subscription · every month'],
      ['No subcategory', 500, 6, '1 expense'],
    ]);
    expect(items[0]!.expenseIds).toEqual(['c1', 'c2']);
  });

  it('groups types from paid expenses, naming the payments and counting other expenses', () => {
    const { type } = categoryBreakdown(expenses, subcategories, payments);
    expect(type.map((s) => [s.name, s.spent, s.percent, s.detail])).toEqual([
      ['Other spending', 4700, 54, 'Subcategories and one-off expenses · 4 expenses'],
      ['Subscriptions', 2298, 26, 'Netflix, Spotify'],
      ['Bills', 1699, 20, 'Cinema pass'],
    ]);
    expect(type.flatMap((s) => s.expenseIds).sort()).toEqual(expenses.map((e) => e.id).sort());
  });

  it('counts payment expenses only under their payment, even with an old expense subcategory', () => {
    const { items, type } = categoryBreakdown([
      expense('a', 200, 'cinema', 'netflix'), expense('b', 300, 'cinema', 'netflix'),
    ], subcategories, payments);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: 'Netflix', spent: 500, percent: 100, expenseIds: ['a', 'b'] });
    expect(type[0]).toMatchObject({ name: 'Subscriptions', detail: 'Netflix', spent: 500 });
  });

  it('retains names of removed subcategories and ended or replaced schedules in history', () => {
    const old = { ...payment('old', 'Old plan', 'bill', '3-months'), deletedAt: '2026-11-29', paused: true, endDate: '2026-10-01' };
    const { items } = categoryBreakdown([expense('a', 100, 'events'), expense('b', 200, null, 'old')], subcategories, [old]);
    expect(items.map((s) => [s.name, s.detail])).toEqual([
      ['Old plan', 'Bill · every 3 months'], ['Events', 'Subcategory · 1 expense'],
    ]);
  });

  it('sorts No subcategory by spending too and handles references whose rows are missing', () => {
    const { items, type } = categoryBreakdown([
      expense('a', 100, 'cinema'), expense('b', 300, 'missing', 'missing'), expense('c', 50),
    ], subcategories, []);
    expect(items.map((s) => [s.name, s.spent])).toEqual([['No subcategory', 350], ['Cinema', 100]]);
    expect(type[0]).toMatchObject({ name: 'Other spending', spent: 450, percent: 100 });
  });

  it('keeps identically named items distinct by id and ignores deleted expenses and unpaid schedules', () => {
    const { items } = categoryBreakdown([
      expense('a', 100, 'cinema'), expense('b', 100, null, 'p'), { ...expense('deleted', 10000), deletedAt: '2026-11-29' },
    ], subcategories, [payment('p', 'Cinema'), payment('unused', 'Unused')]);
    expect(items).toHaveLength(2);
    expect(items.map((s) => s.percent)).toEqual([50, 50]);
    expect(new Set(items.map((s) => s.id)).size).toBe(2);
  });

  it('returns no groups with no expenses, and avoids division by zero', () => {
    expect(categoryBreakdown([], subcategories, payments)).toEqual({ items: [], type: [] });
    expect(categoryBreakdown([expense('zero', 0)], [], []).items[0]!.percent).toBe(0);
  });
});
