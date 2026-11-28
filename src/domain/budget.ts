import { monthOf, type IsoDate } from './dates.ts';
import type { Id, Period, SyncFields } from './model.ts';
import type { Pence } from './money.ts';

/** A month as `YYYY-MM` for a monthly ledger, or a year as `YYYY` for a yearly one. */
export type PeriodKey = string;

/**
 * The budget for one category in a ledger, from a month (or year) onwards.
 * Changing a budget adds a row with a later `startsFrom`, so past periods keep
 * the budget they had. An amount of 0 means "no budget" from then on.
 */
export interface Budget extends SyncFields {
  id: Id;
  ledgerCategoryId: Id;
  startsFrom: PeriodKey;
  amount: Pence;
}

export function periodKey(period: Period, date: IsoDate): PeriodKey {
  return period === 'month' ? monthOf(date) : date.slice(0, 4);
}

/** The period after `key`: "2026-12" → "2027-01", "2026" → "2027". */
export function nextPeriodKey(period: Period, key: PeriodKey): PeriodKey {
  if (period === 'year') return String(Number(key) + 1);
  const [y, m] = key.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** The period before `key`: "2027-01" → "2026-12", "2026" → "2025". */
export function previousPeriodKey(period: Period, key: PeriodKey): PeriodKey {
  if (period === 'year') return String(Number(key) - 1);
  const [y, m] = key.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** How much was spent in each ledger category, from a list of expenses. */
export function spentByCategory(expenses: readonly { ledgerCategoryId: Id; amount: Pence }[]): Map<Id, Pence> {
  const totals = new Map<Id, Pence>();
  for (const e of expenses) totals.set(e.ledgerCategoryId, (totals.get(e.ledgerCategoryId) ?? 0) + e.amount);
  return totals;
}

/** The category's budget in a period: the latest one that started on or before it, or 0 if none. */
export function budgetInForce(budgets: readonly Budget[], ledgerCategoryId: Id, key: PeriodKey): Pence {
  let found: Budget | undefined;
  for (const budget of budgets) {
    if (budget.deletedAt !== null || budget.ledgerCategoryId !== ledgerCategoryId || budget.startsFrom > key) continue;
    if (!found || budget.startsFrom > found.startsFrom) found = budget;
  }
  return found?.amount ?? 0;
}

/** Every category's budget in a period, and their total (a ledger's budget is the sum of its categories'). */
export function ledgerBudget(
  budgets: readonly Budget[],
  ledgerCategoryIds: readonly Id[],
  key: PeriodKey,
): { total: Pence; byCategory: Map<Id, Pence> } {
  const byCategory = new Map(ledgerCategoryIds.map((id) => [id, budgetInForce(budgets, id, key)]));
  let total = 0;
  for (const amount of byCategory.values()) total += amount;
  return { total, byCategory };
}

export type Pace = 'on-track' | 'above-pace' | 'over';

/** How a period's spending compares with its budget and with how much of the period has gone. */
export interface Progress {
  budget: Pence;
  spent: Pence;
  /** Budget minus spent; negative when over budget. */
  left: Pence;
  /** Spent as a share of the budget (can be more than 1). */
  spentShare: number;
  /** How much of the period has gone, today included (0 to 1). */
  elapsedShare: number;
  pace: Pace;
  /** Days left in the period, today included; 0 for a past period. */
  daysLeft: number;
  /** What can be spent each remaining day without going over, for the current period; null otherwise. */
  perDay: Pence | null;
}

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const dayOfYear = (date: IsoDate) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
};

function periodDays(period: Period, key: PeriodKey): number {
  if (period === 'year') {
    const y = Number(key);
    return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 366 : 365;
  }
  const [y, m] = key.split('-').map(Number) as [number, number];
  return daysInMonth(y, m);
}

/** Days of the period gone by `today`, today included: all of them for a past period, none for a future one. */
function daysGone(period: Period, key: PeriodKey, today: IsoDate): number {
  const current = periodKey(period, today);
  if (key < current) return periodDays(period, key);
  if (key > current) return 0;
  return period === 'year' ? dayOfYear(today) : Number(today.slice(8, 10));
}

export function progress(period: Period, key: PeriodKey, budget: Pence, spent: Pence, today: IsoDate): Progress {
  const total = periodDays(period, key);
  const gone = daysGone(period, key, today);
  const isCurrent = key === periodKey(period, today);
  const daysLeft = isCurrent ? total - gone + 1 : key > periodKey(period, today) ? total : 0;
  const left = budget - spent;
  const spentShare = budget > 0 ? spent / budget : spent > 0 ? Infinity : 0;
  // Today counts as gone, so spending on the 1st of the month isn't "above pace" straight away.
  const elapsedShare = gone / total;
  const pace: Pace = left < 0 ? 'over' : spentShare <= elapsedShare ? 'on-track' : 'above-pace';
  const perDay = isCurrent && left > 0 && daysLeft > 0 ? Math.floor(left / daysLeft) : isCurrent ? 0 : null;
  return { budget, spent, left, spentShare, elapsedShare, pace, daysLeft, perDay };
}

/** One change to the budgets table: a new or changed row (by ID), or a row to delete. */
export type BudgetChange = { type: 'put'; budget: Budget } | { type: 'delete'; id: Id };

/**
 * What to save so that, from `startsFrom` onwards, each category's budget is
 * the amount given. Earlier periods keep their budgets. Budgets planned for
 * after `startsFrom` are replaced, since the new amounts apply from then on.
 * A category whose budget already is that amount from `startsFrom` gets no row.
 */
export function planBudgetSave(
  existing: readonly Budget[],
  amounts: ReadonlyMap<Id, Pence>,
  startsFrom: PeriodKey,
  makeBudget: (ledgerCategoryId: Id, amount: Pence) => Budget,
): BudgetChange[] {
  const changes: BudgetChange[] = [];
  for (const [ledgerCategoryId, amount] of amounts) {
    const own = existing.filter((b) => b.deletedAt === null && b.ledgerCategoryId === ledgerCategoryId);
    for (const later of own.filter((b) => b.startsFrom > startsFrom)) changes.push({ type: 'delete', id: later.id });
    const same = own.find((b) => b.startsFrom === startsFrom);
    const before = budgetInForce(
      own.filter((b) => b.startsFrom < startsFrom),
      ledgerCategoryId,
      startsFrom,
    );
    if (same) {
      if (amount === before) changes.push({ type: 'delete', id: same.id });
      else if (same.amount !== amount) changes.push({ type: 'put', budget: { ...same, amount } });
    } else if (amount !== before) {
      changes.push({ type: 'put', budget: makeBudget(ledgerCategoryId, amount) });
    }
  }
  return changes;
}
