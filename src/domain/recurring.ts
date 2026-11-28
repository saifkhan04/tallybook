import { addDays, isIsoDate, type IsoDate } from './dates.ts';
import { validateExpense, type ExpenseProblem } from './expense.ts';
import type { Category, Id, RecurringKind, SyncFields } from './model.ts';
import type { Pence } from './money.ts';
import { uuidV5 } from './uuid.ts';

export type { RecurringKind } from './model.ts';
export type RecurringEvery = 'month' | 'year';

/** A rule that adds the same expense every month or every year. */
export interface Recurring extends SyncFields {
  id: Id;
  ledgerCategoryId: Id;
  subcategoryId: Id | null;
  amount: Pence;
  note: string | null;
  kind: RecurringKind;
  every: RecurringEvery;
  /** The first payment's date; later ones fall on the same day of the month (or year). */
  startDate: IsoDate;
  /** The last date a payment can fall on, or null to repeat forever. */
  endDate: IsoDate | null;
  paused: boolean;
}

/** A new recurring payment as entered. Its kind comes from the category. */
export type NewRecurring = Pick<
  Recurring,
  'ledgerCategoryId' | 'subcategoryId' | 'amount' | 'note' | 'every' | 'startDate' | 'endDate'
>;

export type RecurringProblem = ExpenseProblem | 'end-before-start' | 'category-not-recurring';

/** How quick add offers Repeat for a category. */
export type RepeatRule = 'always' | 'optional' | 'never';

/** Subscriptions always repeat, bills may repeat, anything else never does. */
export function repeatRule(category: Pick<Category, 'recurring'>): RepeatRule {
  if (category.recurring === 'subscription') return 'always';
  if (category.recurring === 'bill') return 'optional';
  return 'never';
}

export function validateRecurring(recurring: NewRecurring): RecurringProblem[] {
  const problems: RecurringProblem[] = validateExpense({ ...recurring, date: recurring.startDate });
  if (recurring.endDate !== null) {
    if (!isIsoDate(recurring.endDate)) problems.push('date-invalid');
    else if (recurring.endDate < recurring.startDate) problems.push('end-before-start');
  }
  return problems;
}

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');

/** The date in a given month for a payment day, moved to the month's last day if it's shorter. */
function occurrence(year: number, monthIndex: number, day: number): IsoDate {
  const y = year + Math.floor(monthIndex / 12);
  const m = (((monthIndex % 12) + 12) % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

/** Safety cap: 100 years of monthly payments. */
const MAX_OCCURRENCES = 1200;

/**
 * Every date a recurring payment falls on, from its start up to and including
 * `upTo` (and never after its end date). A payment on the 29th, 30th or 31st
 * falls on the last day of shorter months; one on 29 February falls on
 * 28 February in other years.
 */
export function dueDates(recurring: Pick<Recurring, 'every' | 'startDate' | 'endDate'>, upTo: IsoDate): IsoDate[] {
  const last = recurring.endDate !== null && recurring.endDate < upTo ? recurring.endDate : upTo;
  const [y, m, d] = recurring.startDate.split('-').map(Number) as [number, number, number];
  const dates: IsoDate[] = [];
  for (let i = 0; i < MAX_OCCURRENCES; i++) {
    const date = recurring.every === 'month' ? occurrence(y, m - 1 + i, d) : occurrence(y + i, m - 1, d);
    if (date > last) break;
    dates.push(date);
  }
  return dates;
}

/** Namespace for the IDs of expenses added by recurring payments. Never change it. */
const RECURRING_EXPENSE_NAMESPACE = 'b7a6f2d0-6c1e-4f7a-9a43-2d5e8c1f0a37';

/**
 * The ID of the expense a recurring payment adds on a date. Always the same for
 * the same payment and date, so it can't be added twice, even by two devices.
 */
export function recurringExpenseId(recurringId: Id, date: IsoDate): Id {
  return uuidV5(`${recurringId}/${date}`, RECURRING_EXPENSE_NAMESPACE);
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * "every month on the 28th" or "every year on 14 March". A monthly payment on
 * the 29th to 31st still says its own day; shorter months use their last day.
 */
export function describeSchedule(every: RecurringEvery, startDate: IsoDate): string {
  const [y, m, d] = startDate.split('-').map(Number) as [number, number, number];
  if (every === 'year') return `every year on ${dayMonth.format(new Date(Date.UTC(y, m - 1, d)))}`;
  return `every month on the ${ordinal(d)}`;
}

/**
 * The first payment after `today` (today's has already been added), or null
 * when there are none left because the payment has ended. A paused payment
 * still has a next date; it just isn't added while paused.
 */
export function nextDueDate(recurring: Pick<Recurring, 'every' | 'startDate' | 'endDate'>, today: IsoDate): IsoDate | null {
  // Every schedule has a payment within 400 days, unless it has ended.
  return dueDates(recurring, addDays(today, 400)).find((date) => date > today) ?? null;
}

export type RecurringStatus = 'active' | 'paused' | 'ended';

export function recurringStatus(recurring: Pick<Recurring, 'every' | 'startDate' | 'endDate' | 'paused'>, today: IsoDate): RecurringStatus {
  if (nextDueDate(recurring, today) === null) return 'ended';
  return recurring.paused ? 'paused' : 'active';
}

/** "1st of the month" or "every 14 March", for a list. */
export function describeDay(every: RecurringEvery, startDate: IsoDate): string {
  const [y, m, d] = startDate.split('-').map(Number) as [number, number, number];
  if (every === 'year') return `every ${dayMonth.format(new Date(Date.UTC(y, m - 1, d)))}`;
  return `${ordinal(d)} of the month`;
}

/** What active recurring payments cost: each month (bills and subscriptions) and each year. */
export interface RecurringTotals {
  monthly: { bills: Pence; subscriptions: Pence; total: Pence };
  yearly: Pence;
}

export function recurringTotals(
  recurring: readonly Pick<Recurring, 'every' | 'startDate' | 'endDate' | 'paused' | 'amount' | 'kind' | 'deletedAt'>[],
  today: IsoDate,
): RecurringTotals {
  const totals: RecurringTotals = { monthly: { bills: 0, subscriptions: 0, total: 0 }, yearly: 0 };
  for (const r of recurring) {
    if (r.deletedAt !== null || recurringStatus(r, today) !== 'active') continue;
    if (r.every === 'year') {
      totals.yearly += r.amount;
      continue;
    }
    if (r.kind === 'bill') totals.monthly.bills += r.amount;
    else totals.monthly.subscriptions += r.amount;
    totals.monthly.total += r.amount;
  }
  return totals;
}
