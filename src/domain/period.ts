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
