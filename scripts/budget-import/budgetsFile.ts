import { parseAmount } from '../../src/domain/money.ts';

/** One starting budget from the budgets file: a category in a ledger, from a month or year. */
export interface BudgetInput {
  ledger: string;
  category: string;
  /** `YYYY-MM` for a monthly ledger, `YYYY` for a yearly one. */
  startsFrom: string;
  /** In pence; 0 means no budget. */
  amount: number;
}

/** A ledger's own total from a month or year, from the table's **Total** row. */
export interface TotalInput {
  ledger: string;
  /** `YYYY-MM` for a monthly ledger, `YYYY` for a yearly one. */
  startsFrom: string;
  /** In pence. */
  amount: number;
}

export interface BudgetsFile {
  budgets: BudgetInput[];
  totals: TotalInput[];
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

/**
 * Reads starting budgets from a Markdown file: a `## Ledger` heading per
 * ledger, then a table whose first column is the category and whose other
 * columns are headed `From 2026-01` (or `From 2026`) with amounts in pounds.
 * Blank amounts mean 0. A **Total** row sets the ledger's own total for each
 * column that has one, so it can be less than its categories add up to; other
 * bold rows are skipped.
 */
export function parseBudgetsFile(markdown: string): BudgetsFile {
  const budgets: BudgetInput[] = [];
  const totals: TotalInput[] = [];
  let ledger: string | null = null;
  let columns: (string | null)[] | null = null;

  for (const [index, line] of markdown.split('\n').entries()) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      ledger = heading[1]!;
      columns = null;
      continue;
    }
    if (!line.trim().startsWith('|')) {
      columns = null;
      continue;
    }
    const row = cells(line);
    if (row.every((cell) => /^:?-+:?$/.test(cell))) continue; // the |---| line
    if (columns === null) {
      columns = row.slice(1).map((cell) => /^From\s+(\d{4}(?:-\d{2})?)$/i.exec(cell)?.[1] ?? null);
      continue;
    }
    if (!ledger) throw new Error(`Line ${index + 1}: a table before any "## Ledger" heading`);
    const [category = '', ...amounts] = row;
    const isTotal = /^\*\*\s*total\s*\*\*$/i.test(category);
    if ((category.startsWith('**') && !isTotal) || category === '') continue;
    amounts.forEach((text, i) => {
      const startsFrom = columns?.[i];
      if (!startsFrom) return;
      const cleaned = text.replace(/[£,*\s]/g, '');
      // A blank total leaves that column's total as it was.
      if (isTotal && cleaned === '') return;
      const amount = cleaned === '' ? 0 : parseAmount(cleaned);
      if (amount === null) throw new Error(`Line ${index + 1}: "${text}" isn't an amount`);
      if (isTotal) totals.push({ ledger: ledger!, startsFrom, amount });
      else budgets.push({ ledger: ledger!, category, startsFrom, amount });
    });
  }
  return { budgets, totals };
}
