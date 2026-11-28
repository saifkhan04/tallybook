import { formatMonth, monthOf, monthRange, type IsoDate } from './dates.ts';
import type { Period } from './model.ts';

/** The stretch of time a ledger's home shows: this month, or this year. */
export interface PeriodRange {
  first: IsoDate;
  last: IsoDate;
  /** "November 2026" for a month, "2026" for a year. */
  label: string;
  /** "this month" or "this year", for sentences such as "No expenses yet this month". */
  relative: string;
}

/** The month or year (depending on the ledger's period) that contains `date`. */
export function periodContaining(period: Period, date: IsoDate): PeriodRange {
  if (period === 'month') {
    const month = monthOf(date);
    return { ...monthRange(month), label: formatMonth(month), relative: 'this month' };
  }
  const year = date.slice(0, 4);
  return { first: `${year}-01-01`, last: `${year}-12-31`, label: year, relative: 'this year' };
}

/** The month (`YYYY-MM`) or year (`YYYY`) named by a period key. */
export function periodOfKey(period: Period, key: string): PeriodRange {
  return periodContaining(period, period === 'month' ? `${key}-01` : `${key}-01-01`);
}

/** A choice in Transactions' month-or-year menu. */
export interface PeriodOption {
  /** `YYYY-MM` for a month, `YYYY` for a whole year. */
  key: string;
  label: string;
}

const shortMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Every month from the first expense to today, newest first, then each whole
 * year ("All of 2026"), newest first. With no expenses, just this month and year.
 */
export function periodOptions(firstDate: IsoDate | null, today: IsoDate): PeriodOption[] {
  const start = monthOf(firstDate !== null && firstDate < today ? firstDate : today);
  const end = monthOf(today);
  const months: PeriodOption[] = [];
  let [y, m] = end.split('-').map(Number) as [number, number];
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push({ key, label: shortMonth.format(new Date(Date.UTC(y, m - 1, 1))) });
    if (key <= start) break;
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  const years: PeriodOption[] = [];
  for (let year = Number(end.slice(0, 4)); year >= Number(start.slice(0, 4)); year--) {
    years.push({ key: String(year), label: `All of ${year}` });
  }
  return [...months, ...years];
}

/** The dates a Transactions period covers: a month (`YYYY-MM`) or a whole year (`YYYY`). */
export function periodBounds(key: string): PeriodRange {
  return periodOfKey(key.length === 4 ? 'year' : 'month', key);
}
