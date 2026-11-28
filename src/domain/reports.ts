import { budgetInForce, type Budget } from './budget.ts';
import { monthsOfYear } from './categoryStats.ts';
import { formatMonth, monthOf, type IsoDate } from './dates.ts';
import type { Id } from './model.ts';
import type { Pence } from './money.ts';

interface Spend {
  ledgerCategoryId: Id;
  amount: Pence;
  date: IsoDate;
}

/** The months of `year` that have started by `today`: all 12 for a past year, none for a future one. */
export function monthsSoFar(year: string, today: IsoDate): string[] {
  const current = monthOf(today);
  return monthsOfYear(year).filter((month) => month <= current);
}

/** Spending per month of a year, January to December. */
export function spentByMonth(expenses: readonly Spend[], year: string): Map<string, Pence> {
  const totals = new Map(monthsOfYear(year).map((m) => [m, 0]));
  for (const e of expenses) {
    const month = monthOf(e.date);
    if (totals.has(month)) totals.set(month, totals.get(month)! + e.amount);
  }
  return totals;
}

/** The short month name: "2026-06" → "Jun". */
export const shortMonthName = (month: string) => formatMonth(month).split(' ')[0]!.slice(0, 3);

/**
 * A monthly ledger's year: what was spent and budgeted in the months so far,
 * and the monthly budget in force each month (from its categories' budgets).
 */
export interface MonthlyYear {
  spent: Pence;
  budgetSoFar: Pence;
  /** Budget so far minus spent; negative when over. */
  under: Pence;
  averagePerMonth: Pence;
  months: { month: string; spent: Pence; budget: Pence; over: boolean; started: boolean }[];
  /** "£1,600, then £1,850 from Jun", or null with no budget. */
  budgetSteps: string | null;
  overMonths: string[];
}

export function monthlyYear(
  expenses: readonly Spend[],
  budgets: readonly Budget[],
  ledgerCategoryIds: readonly Id[],
  year: string,
  today: IsoDate,
  formatAmount: (amount: Pence) => string,
): MonthlyYear {
  const byMonth = spentByMonth(expenses, year);
  const started = new Set(monthsSoFar(year, today));
  const budgetFor = (month: string) => ledgerCategoryIds.reduce((sum, id) => sum + budgetInForce(budgets, id, month), 0);
  const months = monthsOfYear(year).map((month) => {
    const spent = byMonth.get(month) ?? 0;
    const budget = budgetFor(month);
    return { month, spent, budget, over: budget > 0 && spent > budget, started: started.has(month) };
  });
  const soFar = months.filter((m) => m.started);
  const spent = soFar.reduce((sum, m) => sum + m.spent, 0);
  const budgetSoFar = soFar.reduce((sum, m) => sum + m.budget, 0);

  // The budget's steps through the year, such as "£1,600, then £1,850 from Jun".
  const steps: string[] = [];
  let last: Pence | null = null;
  for (const m of months) {
    if (m.budget === last) continue;
    // No budget at the start of the year says nothing; later on it says "none from Aug".
    if (!(last === null && m.budget === 0)) {
      const amount = m.budget === 0 ? 'none' : formatAmount(m.budget);
      steps.push(steps.length === 0 && m.month.endsWith('-01') ? amount : `${amount} from ${shortMonthName(m.month)}`);
    }
    last = m.budget;
  }
  const anyBudget = months.some((m) => m.budget > 0);

  return {
    spent,
    budgetSoFar,
    under: budgetSoFar - spent,
    averagePerMonth: soFar.length > 0 ? Math.round(spent / soFar.length) : 0,
    months,
    budgetSteps: anyBudget ? steps.join(', then ') : null,
    overMonths: soFar.filter((m) => m.over).map((m) => shortMonthName(m.month)),
  };
}

/** Spending so far in the year as a running total at the end of each month that has started. */
export function runningTotals(byMonth: ReadonlyMap<string, Pence>, year: string, today: IsoDate): Pence[] {
  let total = 0;
  return monthsSoFar(year, today).map((month) => (total += byMonth.get(month) ?? 0));
}

/** Each ledger category's spending in a year, biggest first, with its share of the total. */
export function categoryTotals(expenses: readonly Spend[]): { ledgerCategoryId: Id; spent: Pence; percent: number }[] {
  const totals = new Map<Id, Pence>();
  for (const e of expenses) totals.set(e.ledgerCategoryId, (totals.get(e.ledgerCategoryId) ?? 0) + e.amount);
  const all = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals.entries()]
    .map(([ledgerCategoryId, spent]) => ({ ledgerCategoryId, spent, percent: all > 0 ? Math.round((spent / all) * 100) : 0 }))
    .sort((a, b) => b.spent - a.spent);
}

/** A yearly ledger's year: spending against the yearly budget, the running total and the biggest month. */
export interface YearlyYear {
  spent: Pence;
  /** The year's budget (the sum of its categories' budgets); 0 with none. */
  budget: Pence;
  months: { month: string; spent: Pence; started: boolean }[];
  /** The running total at the end of each month so far. */
  running: Pence[];
  /** The month with the most spending so far, or null with none. */
  biggest: { month: string; spent: Pence } | null;
}

export function yearlyYear(
  expenses: readonly Spend[],
  budgets: readonly Budget[],
  ledgerCategoryIds: readonly Id[],
  year: string,
  today: IsoDate,
): YearlyYear {
  const byMonth = spentByMonth(expenses, year);
  const started = new Set(monthsSoFar(year, today));
  const months = monthsOfYear(year).map((month) => ({ month, spent: byMonth.get(month) ?? 0, started: started.has(month) }));
  let biggest: YearlyYear['biggest'] = null;
  for (const m of months) if (m.spent > 0 && (biggest === null || m.spent > biggest.spent)) biggest = m;
  return {
    spent: months.reduce((sum, m) => sum + m.spent, 0),
    budget: ledgerCategoryIds.reduce((sum, id) => sum + budgetInForce(budgets, id, year), 0),
    months,
    running: runningTotals(byMonth, year, today),
    biggest: biggest && { month: biggest.month, spent: biggest.spent },
  };
}

/** One category's line in a report. */
export interface CategoryRow {
  ledgerCategoryId: Id;
  spent: Pence;
  /** The budget in force for `key`; 0 with none. */
  budget: Pence;
  /** Whole per cent of all the spending. */
  percent: number;
}

/**
 * Every category of a ledger with what it spent, biggest first; categories
 * that spent the same keep the order given (the ledger's own order).
 */
export function categoryRows(
  expenses: readonly Spend[],
  budgets: readonly Budget[],
  ledgerCategoryIds: readonly Id[],
  key: string,
): CategoryRow[] {
  const spent = new Map<Id, Pence>(ledgerCategoryIds.map((id) => [id, 0]));
  for (const e of expenses) if (spent.has(e.ledgerCategoryId)) spent.set(e.ledgerCategoryId, spent.get(e.ledgerCategoryId)! + e.amount);
  const total = [...spent.values()].reduce((a, b) => a + b, 0);
  return ledgerCategoryIds
    .map((ledgerCategoryId) => {
      const amount = spent.get(ledgerCategoryId)!;
      return {
        ledgerCategoryId,
        spent: amount,
        budget: budgetInForce(budgets, ledgerCategoryId, key),
        percent: total > 0 ? Math.round((amount / total) * 100) : 0,
      };
    })
    .sort((a, b) => b.spent - a.spent);
}
