import { describe, expect, it } from 'vitest';
import { csvFileName, describeExport, expensesCsv, type CsvExpense } from './csv.ts';

const expense = (overrides: Partial<CsvExpense>): CsvExpense => ({
  date: '2026-11-03',
  ledger: 'Everyday',
  category: 'Dining',
  subcategory: null,
  amount: 450,
  note: null,
  payment: null,
  repeats: null,
  ...overrides,
});

describe('expensesCsv', () => {
  it('writes a header and one row per expense, oldest first', () => {
    const csv = expensesCsv([
      expense({ subcategory: 'Cafés', note: 'Flat white' }),
      expense({ date: '2026-11-01', category: 'Bills', subcategory: null, payment: 'Rent', amount: 130000, repeats: 'month' }),
      expense({ date: '2026-11-10', ledger: 'Shopping', category: 'Clothes', amount: 6400, repeats: 'year' }),
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Date,Ledger,Category,Subcategory,Amount,Note,Payment,Repeats',
      '2026-11-01,Everyday,Bills,,1300.00,,Rent,Monthly',
      '2026-11-03,Everyday,Dining,Cafés,4.50,Flat white,,',
      '2026-11-10,Shopping,Clothes,,64.00,,,Yearly',
      '',
    ]);
  });

  it('quotes commas, quotes and line breaks, and stops notes being read as formulas', () => {
    const csv = expensesCsv([
      expense({ note: 'Pizza, wine and "dessert"' }),
      expense({ note: 'Line one\nline two' }),
      expense({ note: '=SUM(A1:A9)' }),
      expense({ note: '-5 off' }),
    ]);
    const rows = csv.slice(1).split('\r\n');
    expect(rows[1]).toBe('2026-11-03,Everyday,Dining,,4.50,"Pizza, wine and ""dessert""",,');
    expect(rows[2]).toBe('2026-11-03,Everyday,Dining,,4.50,"Line one\nline two",,');
    expect(rows[3]).toBe("2026-11-03,Everyday,Dining,,4.50,'=SUM(A1:A9),,");
    expect(rows[4]).toBe("2026-11-03,Everyday,Dining,,4.50,'-5 off,,");
  });

  it('is just the header with no expenses', () => {
    expect(expensesCsv([])).toBe('\uFEFFDate,Ledger,Category,Subcategory,Amount,Note,Payment,Repeats\r\n');
  });

  it('names the file by day', () => {
    expect(csvFileName('2026-11-28')).toBe('tally-expenses-2026-11-28.csv');
  });
});

describe('describeExport', () => {
  it('says how many expenses and which months', () => {
    expect(describeExport(0, null, null)).toBe('No expenses yet');
    expect(describeExport(1, '2026-11-03', '2026-11-03')).toBe('1 expense, November 2026');
    expect(describeExport(771, '2026-01-01', '2026-11-28')).toBe('771 expenses, Jan–Nov 2026');
    expect(describeExport(1204, '2025-06-01', '2026-11-28')).toBe('1,204 expenses, Jun 2025 – Nov 2026');
  });
});
