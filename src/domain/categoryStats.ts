import type { PeriodKey } from './budget.ts';
import { formatMonth, monthOf, type IsoDate } from './dates.ts';
import type { Id } from './model.ts';
import type { Pence } from './money.ts';

interface Spend {
  subcategoryId: Id | null;
  amount: Pence;
  date: IsoDate;
}

/** One subcategory's share of a category's spending; `id` is null for expenses with no subcategory. */
export interface SubcategoryShare {
  id: Id | null;
  name: string;
  spent: Pence;
  count: number;
  /** Whole per cent of the category's total. */
  percent: number;
}

/**
 * How spending splits between a category's subcategories, biggest first,
 * with "No subcategory" last. Subcategories with no spending are left out.
 */
export function subcategorySplit(
  expenses: readonly Spend[],
  subcategories: readonly { id: Id; name: string }[],
): SubcategoryShare[] {
  const total = expenses.reduce((sum, e) => sum + e.amount, 0);
  const names = new Map(subcategories.map((s) => [s.id, s.name]));
  const byId = new Map<Id | null, { spent: Pence; count: number }>();
  for (const e of expenses) {
    // An expense whose subcategory was removed counts as having none.
    const id = e.subcategoryId !== null && names.has(e.subcategoryId) ? e.subcategoryId : null;
    const entry = byId.get(id) ?? { spent: 0, count: 0 };
    entry.spent += e.amount;
    entry.count += 1;
    byId.set(id, entry);
  }
  const shares = [...byId.entries()].map(([id, { spent, count }]) => ({
    id,
    name: id === null ? 'No subcategory' : names.get(id)!,
    spent,
    count,
    percent: total > 0 ? Math.round((spent / total) * 100) : 0,
  }));
  return shares.sort((a, b) => {
    if ((a.id === null) !== (b.id === null)) return a.id === null ? 1 : -1;
    return b.spent - a.spent;
  });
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
