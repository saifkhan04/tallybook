import { describe, expect, it } from 'vitest';
import {
  describeDay,
  describeSchedule,
  dueDates,
  nextDueDate,
  ordinal,
  recurringExpenseId,
  recurringStatus,
  recurringTotals,
  validateRecurring,
  type NewRecurring,
} from './recurring.ts';
import { sha1, uuidV5 } from './uuid.ts';

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

describe('uuidV5', () => {
  it('matches known SHA-1 digests', () => {
    expect(hex(sha1(new Uint8Array()))).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(hex(sha1(new TextEncoder().encode('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    // 56 bytes: needs a second padding block.
    expect(hex(sha1(new TextEncoder().encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe(
      '84983e441c3bd26ebaae4aa1f95129e5e54670f1',
    );
  });

  // Expected values from Python's uuid.uuid5.
  it('matches reference v5 UUIDs', () => {
    expect(uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    );
    expect(uuidV5('café ☕', 'b7a6f2d0-6c1e-4f7a-9a43-2d5e8c1f0a37')).toBe('a65f0510-64ad-5dd5-a3db-b15ebc5b51cc');
  });
});

describe('recurringExpenseId', () => {
  it('is the same for the same payment and date, and different otherwise', () => {
    const id = recurringExpenseId('0b6f1c6e-1d2a-4c55-9f0e-3b8a7d2c1e90', '2026-12-01');
    expect(id).toBe('cd25c747-0a3b-5d4e-ae69-ec268fce440e');
    expect(recurringExpenseId('0b6f1c6e-1d2a-4c55-9f0e-3b8a7d2c1e90', '2026-12-01')).toBe(id);
    expect(recurringExpenseId('0b6f1c6e-1d2a-4c55-9f0e-3b8a7d2c1e90', '2027-01-01')).not.toBe(id);
  });
});

describe('dueDates', () => {
  it('repeats monthly from the start date up to today', () => {
    expect(dueDates({ every: 'month', startDate: '2026-09-01', endDate: null }, '2026-11-28')).toEqual([
      '2026-09-01',
      '2026-10-01',
      '2026-11-01',
    ]);
  });

  it('includes today and nothing in the future', () => {
    expect(dueDates({ every: 'month', startDate: '2026-11-28', endDate: null }, '2026-11-28')).toEqual(['2026-11-28']);
    expect(dueDates({ every: 'month', startDate: '2026-11-29', endDate: null }, '2026-11-28')).toEqual([]);
  });

  it('moves the 31st to the last day of shorter months', () => {
    expect(dueDates({ every: 'month', startDate: '2026-01-31', endDate: null }, '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
  });

  it('crosses into the next year', () => {
    expect(dueDates({ every: 'month', startDate: '2026-11-15', endDate: null }, '2027-02-15')).toEqual([
      '2026-11-15',
      '2026-12-15',
      '2027-01-15',
      '2027-02-15',
    ]);
  });

  it('repeats yearly, with 29 February falling on the 28th in other years', () => {
    expect(dueDates({ every: 'year', startDate: '2028-02-29', endDate: null }, '2032-03-01')).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('stops at the end date', () => {
    expect(dueDates({ every: 'month', startDate: '2026-01-10', endDate: '2026-03-09' }, '2026-11-28')).toEqual([
      '2026-01-10',
      '2026-02-10',
    ]);
  });
});

describe('validateRecurring', () => {
  const valid: NewRecurring = {
    ledgerCategoryId: 'lc-1',
    amount: 2000,
    name: 'ChatGPT',
    note: null,
    kind: 'subscription',
    every: 'month',
    startDate: '2026-11-28',
    endDate: null,
  };

  it('accepts a valid payment', () => {
    expect(validateRecurring(valid)).toEqual([]);
    expect(validateRecurring({ ...valid, endDate: '2026-11-28' })).toEqual([]);
  });

  it('reports problems', () => {
    expect(validateRecurring({ ...valid, amount: 0 })).toEqual(['amount-missing']);
    expect(validateRecurring({ ...valid, endDate: '2026-11-27' })).toEqual(['end-before-start']);
    expect(validateRecurring({ ...valid, startDate: '2026-02-30' })).toContain('date-invalid');
    expect(validateRecurring({ ...valid, note: 'x'.repeat(201) })).toContain('note-too-long');
  });
});

describe('wording', () => {
  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28, 31].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '28th',
      '31st',
    ]);
  });

  it('describes schedules', () => {
    expect(describeSchedule('month', '2026-11-28')).toBe('every month on the 28th');
    expect(describeSchedule('month', '2026-11-30')).toBe('every month on the 30th');
    expect(describeSchedule('year', '2026-03-14')).toBe('every year on 14 March');
  });

});

describe('next payment and status', () => {
  const monthly = { every: 'month' as const, startDate: '2026-01-01', endDate: null, paused: false };

  it('finds the next payment after today', () => {
    expect(nextDueDate(monthly, '2026-11-29')).toBe('2026-12-01');
    expect(nextDueDate(monthly, '2026-12-01')).toBe('2027-01-01'); // today's is already added
    expect(nextDueDate({ ...monthly, every: 'year', startDate: '2026-03-14' }, '2026-11-29')).toBe('2027-03-14');
    expect(nextDueDate({ ...monthly, startDate: '2027-02-10' }, '2026-11-29')).toBe('2027-02-10');
  });

  it('is ended when no payment is left, and paused when paused', () => {
    expect(nextDueDate({ ...monthly, endDate: '2026-11-29' }, '2026-11-29')).toBeNull();
    expect(recurringStatus({ ...monthly, endDate: '2026-11-29' }, '2026-11-29')).toBe('ended');
    expect(recurringStatus({ ...monthly, paused: true }, '2026-11-29')).toBe('paused');
    expect(recurringStatus(monthly, '2026-11-29')).toBe('active');
  });

  it('describes the day', () => {
    expect(describeDay('month', '2026-01-01')).toBe('1st of the month');
    expect(describeDay('month', '2026-01-22')).toBe('22nd of the month');
    expect(describeDay('year', '2026-03-14')).toBe('every 14 March');
  });

  it('adds up what goes out each month and each year, active payments only', () => {
    const base = { ...monthly, deletedAt: null };
    const totals = recurringTotals(
      [
        { ...base, kind: 'bill', amount: 130000 },
        { ...base, kind: 'subscription', amount: 2000 },
        { ...base, kind: 'subscription', amount: 1499, paused: true },
        { ...base, kind: 'bill', amount: 5000, endDate: '2026-10-01' },
        { ...base, kind: 'bill', amount: 999, deletedAt: '2026-11-01T00:00:00Z' },
        { ...base, kind: 'subscription', amount: 5999, every: 'year', startDate: '2026-03-14' },
      ],
      '2026-11-29',
    );
    expect(totals).toEqual({ monthly: { bills: 130000, subscriptions: 2000, total: 132000 }, yearly: 5999 });
  });
});

describe('every 3 or 6 months', () => {
  it('falls due that many months apart, on the last day of shorter months', () => {
    expect(dueDates({ every: '3-months', startDate: '2026-01-31', endDate: null }, '2026-12-31')).toEqual([
      '2026-01-31',
      '2026-04-30',
      '2026-07-31',
      '2026-10-31',
    ]);
    expect(dueDates({ every: '6-months', startDate: '2026-02-14', endDate: null }, '2027-02-14')).toEqual([
      '2026-02-14',
      '2026-08-14',
      '2027-02-14',
    ]);
  });

  it('describes them and counts them over a year', () => {
    expect(describeSchedule('6-months', '2026-02-14')).toBe('every 6 months from 14 February');
    expect(describeDay('3-months', '2026-02-14')).toBe('every 3 months');
    const base = { startDate: '2026-01-01', endDate: null, paused: false, deletedAt: null, kind: 'subscription' as const };
    const totals = recurringTotals(
      [
        { ...base, every: 'month', amount: 1000 },
        { ...base, every: '6-months', amount: 3000 },
        { ...base, every: '3-months', amount: 500 },
        { ...base, every: 'year', amount: 6000 },
      ],
      '2026-11-29',
    );
    expect(totals.monthly.total).toBe(1000);
    expect(totals.yearly).toBe(3000 * 2 + 500 * 4 + 6000);
  });

  it('needs a name', () => {
    const payment: NewRecurring = {
      ledgerCategoryId: 'lc-1',
      amount: 2000,
      name: ' ',
      note: null,
      kind: 'bill',
      every: '6-months',
      startDate: '2026-11-28',
      endDate: null,
    };
    expect(validateRecurring(payment)).toEqual(['name-missing']);
    expect(validateRecurring({ ...payment, name: 'x'.repeat(41) })).toEqual(['name-too-long']);
  });
});
