import { describe, expect, it } from 'vitest';
import { periodBounds, periodContaining, periodOptions } from './period.ts';

describe('periodOptions', () => {
  it('lists months back to the first expense, then whole years', () => {
    expect(periodOptions('2025-11-20', '2026-02-10')).toEqual([
      { key: '2026-02', label: 'Feb 2026' },
      { key: '2026-01', label: 'Jan 2026' },
      { key: '2025-12', label: 'Dec 2025' },
      { key: '2025-11', label: 'Nov 2025' },
      { key: '2026', label: 'All of 2026' },
      { key: '2025', label: 'All of 2025' },
    ]);
  });

  it('has just this month and year with no expenses', () => {
    expect(periodOptions(null, '2026-11-29')).toEqual([
      { key: '2026-11', label: 'Nov 2026' },
      { key: '2026', label: 'All of 2026' },
    ]);
  });
});

describe('periods', () => {
  it('gives the dates of a month or a year', () => {
    expect(periodBounds('2026-02')).toMatchObject({ first: '2026-02-01', last: '2026-02-28', label: 'February 2026' });
    expect(periodBounds('2026')).toMatchObject({ first: '2026-01-01', last: '2026-12-31', label: '2026' });
    expect(periodContaining('year', '2026-07-04').relative).toBe('this year');
  });
});
