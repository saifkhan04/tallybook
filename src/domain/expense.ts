import { isIsoDate, type IsoDate } from './dates.ts';
import type { Id } from './model.ts';
import { MAX_PENCE, type Pence } from './money.ts';

export interface NewExpense {
  ledgerCategoryId: Id;
  subcategoryId: Id | null;
  amount: Pence;
  date: IsoDate;
  note: string | null;
}

export const MAX_NOTE_LENGTH = 200;

export type ExpenseProblem =
  | 'amount-missing'
  | 'amount-too-large'
  | 'category-missing'
  | 'date-invalid'
  | 'note-too-long';

/** Lists what's wrong with an expense before it's saved. Empty means it's valid. */
export function validateExpense(expense: NewExpense): ExpenseProblem[] {
  const problems: ExpenseProblem[] = [];
  if (!Number.isInteger(expense.amount) || expense.amount <= 0) problems.push('amount-missing');
  else if (expense.amount > MAX_PENCE) problems.push('amount-too-large');
  if (expense.ledgerCategoryId === '') problems.push('category-missing');
  if (!isIsoDate(expense.date)) problems.push('date-invalid');
  if (expense.note !== null && expense.note.length > MAX_NOTE_LENGTH) problems.push('note-too-long');
  return problems;
}

/** Trims a typed note and turns an empty one into null. */
export function cleanNote(note: string): string | null {
  const trimmed = note.trim();
  return trimmed === '' ? null : trimmed;
}

/** Groups items by date, newest day first, keeping each day's order. */
export function groupByDay<T extends { date: IsoDate }>(items: readonly T[]): { date: IsoDate; items: T[] }[] {
  const days = new Map<IsoDate, T[]>();
  for (const item of items) {
    const day = days.get(item.date);
    if (day) day.push(item);
    else days.set(item.date, [item]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, dayItems]) => ({ date, items: dayItems }));
}

/**
 * How an expense reads in a list. The title is the category, or the payment's
 * name for an expense a bill or subscription added. The detail line holds the
 * subcategory and note, each only when there is one, such as "Cafés · Lunch";
 * a payment's expense starts with its category and ends with how often it
 * repeats, such as "Utilities · Repeats monthly".
 */
export function describeExpense(
  expense: { note: string | null; recurringId: string | null },
  names: {
    category: string;
    subcategory: string | null;
    /** The name of the bill or subscription that added it, if it still exists. */
    payment?: string | null;
    /** How often its recurring payment repeats, if it was added by one. */
    repeats: 'month' | '3-months' | '6-months' | 'year' | null;
    /** The ledger's name, for a list that mixes ledgers. */
    ledger?: string | null;
    /** Leave the category out of the detail, for a list that only shows one category. */
    withoutCategory?: boolean;
  },
): { title: string; detail: string } {
  const { category, subcategory, payment = null, repeats, ledger = null, withoutCategory = false } = names;
  const fromPayment = expense.recurringId !== null;
  const title = fromPayment && payment ? payment : category;
  const details: string[] = [];
  if (title !== category && !withoutCategory) details.push(category);
  if (subcategory) details.push(subcategory);
  if (expense.note) details.push(expense.note);
  if (ledger) details.push(ledger);
  if (fromPayment) {
    const how = { month: 'monthly', '3-months': 'every 3 months', '6-months': 'every 6 months', year: 'yearly' };
    details.push(`Repeats ${how[repeats ?? 'month']}`);
  }
  return { title, detail: details.join(' · ') };
}
