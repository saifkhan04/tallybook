import { describe, expect, it } from 'vitest';
import { addDays, formatDay, formatMonth, isIsoDate, monthRange, toIsoDate } from './dates.ts';
import { cleanNote, describeExpense, groupByDay, validateExpense, type NewExpense } from './expense.ts';
import {
  displayTypedAmount,
  formatPence,
  parseAmount,
  pressKey,
  sumPence,
  typedFromPence,
  type KeypadKey,
} from './money.ts';
import { LEDGER_TEMPLATES, STARTER_CATEGORIES } from './templates.ts';

describe('money', () => {
  it('parses typed amounts into pence without floats', () => {
    expect(parseAmount('12')).toBe(1200);
    expect(parseAmount('12.5')).toBe(1250);
    expect(parseAmount('0.07')).toBe(7);
    expect(parseAmount('9.63')).toBe(963);
    expect(parseAmount('12.')).toBe(1200);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('-3')).toBeNull();
    expect(parseAmount('1,000')).toBeNull();
  });

  it('formats pence as pounds', () => {
    expect(formatPence(162239)).toBe('£1,622.39');
    expect(formatPence(5)).toBe('£0.05');
    expect(formatPence(0)).toBe('£0.00');
  });

  it('sums pence exactly', () => {
    expect(sumPence([10, 20, 70])).toBe(100);
  });

  const type = (keys: KeypadKey[]) => keys.reduce(pressKey, '');

  it('builds an amount from keypad presses', () => {
    expect(type(['1', '2', '.', '5'])).toBe('12.5');
    expect(type(['.', '5'])).toBe('0.5');
    expect(type(['0', '0', '7'])).toBe('7');
    expect(type(['1', '.', '2', '3', '4'])).toBe('1.23');
    expect(type(['1', '.', '.', '2'])).toBe('1.2');
    expect(type(['1', '2', 'delete'])).toBe('1');
    expect(type(['delete'])).toBe('');
    expect(type(['9', '9', '9', '9', '9', '9', '9'])).toBe('999999');
  });

  it('shows the amount being typed', () => {
    expect(displayTypedAmount('')).toBe('£0');
    expect(displayTypedAmount('1250')).toBe('£1,250');
    expect(displayTypedAmount('12.')).toBe('£12.');
    expect(displayTypedAmount('12.5')).toBe('£12.5');
  });
});

describe('dates', () => {
  it('reads the local calendar date', () => {
    expect(toIsoDate(new Date(2026, 10, 28, 23, 59))).toBe('2026-11-28');
    expect(toIsoDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });

  it('checks for real dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('28/11/2026')).toBe(false);
  });

  it('adds days across months, years and clock changes', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
  });

  it('gives month ranges, including February in leap years', () => {
    expect(monthRange('2026-11')).toEqual({ first: '2026-11-01', last: '2026-11-30' });
    expect(monthRange('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
  });

  it('formats months and days', () => {
    expect(formatMonth('2026-11')).toBe('November 2026');
    expect(formatDay('2026-11-28', '2026-11-28')).toBe('Today');
    expect(formatDay('2026-11-27', '2026-11-28')).toBe('Yesterday');
    expect(formatDay('2026-11-26', '2026-11-28')).toBe('Thu 26 November');
  });
});

describe('expense', () => {
  const valid: NewExpense = {
    ledgerCategoryId: 'lc-1',
    subcategoryId: null,
    amount: 1250,
    date: '2026-11-28',
    note: null,
  };

  it('accepts a valid expense', () => {
    expect(validateExpense(valid)).toEqual([]);
  });

  it('reports each problem', () => {
    expect(validateExpense({ ...valid, amount: 0 })).toEqual(['amount-missing']);
    expect(validateExpense({ ...valid, amount: 12.5 })).toEqual(['amount-missing']);
    expect(validateExpense({ ...valid, amount: 100_000_000 })).toEqual(['amount-too-large']);
    expect(validateExpense({ ...valid, ledgerCategoryId: '' })).toEqual(['category-missing']);
    expect(validateExpense({ ...valid, date: '2026-02-30' })).toEqual(['date-invalid']);
    expect(validateExpense({ ...valid, note: 'x'.repeat(201) })).toEqual(['note-too-long']);
  });

  it('cleans notes', () => {
    expect(cleanNote('  Lunch  ')).toBe('Lunch');
    expect(cleanNote('   ')).toBeNull();
  });

  it('groups by day, newest first', () => {
    const items = [
      { id: 'a', date: '2026-11-27' },
      { id: 'b', date: '2026-11-28' },
      { id: 'c', date: '2026-11-27' },
    ];
    expect(groupByDay(items)).toEqual([
      { date: '2026-11-28', items: [{ id: 'b', date: '2026-11-28' }] },
      {
        date: '2026-11-27',
        items: [
          { id: 'a', date: '2026-11-27' },
          { id: 'c', date: '2026-11-27' },
        ],
      },
    ]);
  });
});

describe('templates', () => {
  it('has unique category names', () => {
    const names = STARTER_CATEGORIES.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('only uses categories from the starter list', () => {
    const names = new Set(STARTER_CATEGORIES.map((c) => c.name));
    for (const ledger of LEDGER_TEMPLATES) {
      for (const category of ledger.categories) expect(names, `${ledger.name}: ${category}`).toContain(category);
    }
  });

  it('keeps every ledger to seven categories or fewer', () => {
    for (const ledger of LEDGER_TEMPLATES) expect(ledger.categories.length).toBeLessThanOrEqual(7);
  });
});

describe('typedFromPence', () => {
  it('turns pence back into keypad text', () => {
    expect(typedFromPence(1250)).toBe('12.50');
    expect(typedFromPence(1200)).toBe('12');
    expect(typedFromPence(1205)).toBe('12.05');
    expect(typedFromPence(99)).toBe('0.99');
    for (const p of [1, 10, 1250, 99_999_999]) expect(parseAmount(typedFromPence(p))).toBe(p);
  });
});

describe('describeExpense', () => {
  const plain = { note: null, recurringId: null };
  it('titles a one-off expense with its category, with the subcategory and note as hints', () => {
    expect(describeExpense({ ...plain, note: 'Lunch' }, { category: 'Dining', subcategory: 'Cafés', repeats: null })).toEqual({
      title: 'Dining',
      detail: 'Cafés · Lunch',
    });
    expect(describeExpense(plain, { category: 'Dining', subcategory: 'Cafés', repeats: null })).toEqual({
      title: 'Dining',
      detail: 'Cafés',
    });
    expect(describeExpense(plain, { category: 'Dining', subcategory: null, repeats: null })).toEqual({ title: 'Dining', detail: '' });
    expect(describeExpense(plain, { category: 'Dining', subcategory: null, repeats: null, ledger: 'Travel' }).detail).toBe('Travel');
  });

  it('titles a payment’s expense with its name, starting the hints with the category and ending with how often', () => {
    expect(describeExpense({ note: null, recurringId: 'r1' }, { category: 'Utilities', subcategory: null, payment: 'Rent', repeats: 'month' })).toEqual({
      title: 'Rent',
      detail: 'Utilities · Repeats monthly',
    });
    expect(
      describeExpense(
        { note: 'Family plan', recurringId: 'r1' },
        { category: 'Subscriptions', subcategory: null, payment: 'Netflix', repeats: 'month', ledger: 'Everyday' },
      ).detail,
    ).toBe('Subscriptions · Family plan · Everyday · Repeats monthly');
    expect(
      describeExpense({ note: null, recurringId: 'r1' }, { category: 'Giving', subcategory: null, payment: 'Hinge', repeats: 'year', withoutCategory: true }),
    ).toEqual({ title: 'Hinge', detail: 'Repeats yearly' });
    // A payment that's gone leaves the category as the title.
    expect(describeExpense({ note: null, recurringId: 'r1' }, { category: 'Giving', subcategory: null, payment: null, repeats: 'year' })).toEqual({
      title: 'Giving',
      detail: 'Repeats yearly',
    });
  });
});
