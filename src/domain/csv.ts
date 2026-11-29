import { describeMonthRange, type IsoDate } from './dates.ts';
import type { Pence } from './money.ts';
import type { RecurringEvery } from './recurring.ts';

/** One expense as the CSV export writes it, with its names already looked up. */
export interface CsvExpense {
  date: IsoDate;
  ledger: string;
  category: string;
  subcategory: string | null;
  amount: Pence;
  note: string | null;
  /** The bill or subscription that added it; null for one-off expenses. */
  payment: string | null;
  /** How often it repeats, for expenses added by a recurring payment; null for one-off expenses. */
  repeats: RecurringEvery | null;
}

export const CSV_COLUMNS = ['Date', 'Ledger', 'Category', 'Subcategory', 'Amount', 'Note', 'Payment', 'Repeats'] as const;

/**
 * A spreadsheet cell. Text that a spreadsheet would read as a formula gets a
 * leading apostrophe, and text with commas, quotes or line breaks is quoted.
 */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Pence as a plain number a spreadsheet can add up: 1250 → "12.50". */
const amount = (pence: Pence) => (pence / 100).toFixed(2);

const REPEATS: Record<RecurringEvery, string> = {
  month: 'Monthly',
  '3-months': 'Every 3 months',
  '6-months': 'Every 6 months',
  year: 'Yearly',
};

/**
 * Expenses as CSV, oldest first, with a header row. It starts with a byte
 * order mark so Excel reads "£" and accents correctly, and ends lines with
 * CRLF as the CSV standard (RFC 4180) asks.
 */
export function expensesCsv(expenses: readonly CsvExpense[]): string {
  const sorted = [...expenses].sort((a, b) => a.date.localeCompare(b.date));
  const lines = [
    CSV_COLUMNS.join(','),
    ...sorted.map((e) =>
      [
        e.date,
        cell(e.ledger),
        cell(e.category),
        cell(e.subcategory ?? ''),
        amount(e.amount),
        cell(e.note ?? ''),
        cell(e.payment ?? ''),
        e.repeats ? REPEATS[e.repeats] : '',
      ].join(','),
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** The export's file name for a day: "tally-expenses-2026-11-28.csv". */
export const csvFileName = (today: IsoDate) => `tally-expenses-${today}.csv`;

/** What an export holds, for the Settings row: "771 expenses, Jan–Nov 2026". */
export function describeExport(count: number, first: IsoDate | null, last: IsoDate | null): string {
  if (count === 0 || first === null || last === null) return 'No expenses yet';
  return `${count.toLocaleString('en-GB')} ${count === 1 ? 'expense' : 'expenses'}, ${describeMonthRange(first, last)}`;
}
