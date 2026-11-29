import type { PeriodKey } from './budget.ts';
import { formatMonth, monthOf, type IsoDate } from './dates.ts';
import type { Id } from './model.ts';
import type { Pence } from './money.ts';

interface Spend {
  subcategoryId: Id | null;
  amount: Pence;
  date: IsoDate;
}

/** The `count` months ending with `month`, oldest first: ("2026-11", 3) → 2026-09, 2026-10, 2026-11. */
export function monthsEnding(month: string, count: number): string[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const index = y * 12 + (m - 1) - (count - 1 - i);
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/** January to December of a year, as months. */
export function monthsOfYear(year: string): string[] {
  return monthsEnding(`${year}-12`, 12);
}

/** One bar of a month-by-month chart. */
export interface MonthBar {
  month: string;
  /** "Jun", or "J" when `initials` is set. */
  label: string;
  spent: Pence;
  /** The budget in force that month, or null for a chart without a budget line. */
  budget: Pence | null;
}

/** Spending per month for a chart, with each month's own budget when `budgetFor` is given. */
export function monthBars(
  expenses: readonly Spend[],
  months: readonly string[],
  options: { budgetFor?: (month: PeriodKey) => Pence; initials?: boolean } = {},
): MonthBar[] {
  const spent = new Map<string, Pence>();
  for (const e of expenses) spent.set(monthOf(e.date), (spent.get(monthOf(e.date)) ?? 0) + e.amount);
  return months.map((month) => {
    const name = formatMonth(month).split(' ')[0]!;
    return {
      month,
      label: options.initials ? name.slice(0, 1) : name.slice(0, 3),
      spent: spent.get(month) ?? 0,
      budget: options.budgetFor ? options.budgetFor(month) : null,
    };
  });
}
