import { expensesCsv, type CsvExpense } from '../domain/csv.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { TallyDatabase } from './db.ts';
import { live } from './rows.ts';

/** How many expenses an export holds and the dates they span. */
export interface ExportSummary {
  count: number;
  first: IsoDate | null;
  last: IsoDate | null;
}

export async function summariseExpenses(db: TallyDatabase): Promise<ExportSummary> {
  const expenses = (await db.expenses.orderBy('date').toArray()).filter(live);
  return { count: expenses.length, first: expenses[0]?.date ?? null, last: expenses.at(-1)?.date ?? null };
}

/**
 * Every expense in every ledger as CSV, with ledger, category and subcategory
 * names, and whether it came from a recurring payment. Deleted expenses are
 * left out; names of removed categories are still used.
 */
export async function exportExpensesCsv(db: TallyDatabase): Promise<string> {
  const [expenses, ledgers, ledgerCategories, categories, subcategories, recurring] = await Promise.all([
    db.expenses.toArray(),
    db.ledgers.toArray(),
    db.ledgerCategories.toArray(),
    db.categories.toArray(),
    db.subcategories.toArray(),
    db.recurring.toArray(),
  ]);
  const ledgerById = new Map(ledgers.map((l) => [l.id, l]));
  const lcById = new Map(ledgerCategories.map((lc) => [lc.id, lc]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const subcategoryById = new Map(subcategories.map((s) => [s.id, s]));
  const recurringById = new Map(recurring.map((r) => [r.id, r]));

  const rows: CsvExpense[] = expenses.filter(live).map((e) => {
    const lc = lcById.get(e.ledgerCategoryId);
    return {
      date: e.date,
      ledger: (lc && ledgerById.get(lc.ledgerId)?.name) ?? '',
      category: (lc && categoryById.get(lc.categoryId)?.name) ?? '',
      subcategory: e.subcategoryId ? (subcategoryById.get(e.subcategoryId)?.name ?? null) : null,
      amount: e.amount,
      note: e.note,
      payment: e.recurringId ? (recurringById.get(e.recurringId)?.name ?? null) : null,
      repeats: e.recurringId ? (recurringById.get(e.recurringId)?.every ?? 'month') : null,
    };
  });
  return expensesCsv(rows);
}
