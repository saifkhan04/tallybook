import { describe, expect, it } from 'vitest';
import { monthBars, monthsEnding, monthsOfYear, subcategorySplit } from './categoryStats.ts';

const spend = (subcategoryId: string | null, amount: number, date = '2026-11-10') => ({ subcategoryId, amount, date });

describe('subcategorySplit', () => {
  it('sorts by spending, puts no subcategory (or a removed one) last, and gives whole per cents', () => {
    const split = subcategorySplit(
      [spend('a', 5840), spend('b', 3250), spend(null, 350), spend('a', 0), spend('c', 2785), spend('gone', 100)],
      [
        { id: 'a', name: 'Delivery' },
        { id: 'b', name: 'Takeaway' },
        { id: 'c', name: 'Quick bites' },
        { id: 'unused', name: 'Meal deals' },
      ],
    );
    expect(split.map((s) => [s.name, s.spent, s.count, s.percent])).toEqual([
      ['Delivery', 5840, 2, 47],
      ['Takeaway', 3250, 1, 26],
      ['Quick bites', 2785, 1, 23],
      ['No subcategory', 450, 2, 4],
    ]);
  });

  it('is empty with no spending', () => {
    expect(subcategorySplit([], [{ id: 'a', name: 'Delivery' }])).toEqual([]);
  });
});

describe('months for charts', () => {
  it('counts back across a year end', () => {
    expect(monthsEnding('2027-02', 6)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsOfYear('2026')).toHaveLength(12);
    expect(monthsOfYear('2026')[0]).toBe('2026-01');
  });

  it('adds up each month and takes each month its own budget', () => {
    const bars = monthBars(
      [spend(null, 1000, '2026-07-03'), spend(null, 500, '2026-07-20'), spend(null, 2000, '2026-08-01')],
      ['2026-07', '2026-08', '2026-09'],
      { budgetFor: (m) => (m < '2026-08' ? 1200 : 1500) },
    );
    expect(bars).toEqual([
      { month: '2026-07', label: 'Jul', spent: 1500, budget: 1200 },
      { month: '2026-08', label: 'Aug', spent: 2000, budget: 1500 },
      { month: '2026-09', label: 'Sep', spent: 0, budget: 1500 },
    ]);
    expect(monthBars([], ['2026-01'], { initials: true })[0]).toMatchObject({ label: 'J', budget: null });
  });
});
