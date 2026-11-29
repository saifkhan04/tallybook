import { lifePaletteV8 } from './categoryPalette.ts';
import { upgradeRowsToV9 } from './paymentsV9.ts';
import { upgradeRowsToV10 } from './paymentsV10.ts';
import type { Budget, LedgerBudget } from './budget.ts';
import { isIsoDate } from './dates.ts';
import type { Category, Expense, Ledger, LedgerCategory, Subcategory } from './model.ts';
import type { Recurring } from './recurring.ts';

/** Marks a JSON file as a Tally backup. */
export const BACKUP_FORMAT = 'tally-backup';

/** The database schema version this app saves; must match the newest version in `data/db.ts`. */
export const CURRENT_SCHEMA_VERSION = 11;

/** Every saved table, in the order they're restored (parents before the rows that point at them). */
export const BACKUP_TABLES = [
  'categories',
  'subcategories',
  'ledgers',
  'ledgerCategories',
  'budgets',
  'ledgerBudgets',
  'recurring',
  'expenses',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export interface BackupRows {
  categories: Category[];
  subcategories: Subcategory[];
  ledgers: Ledger[];
  ledgerCategories: LedgerCategory[];
  budgets: Budget[];
  ledgerBudgets: LedgerBudget[];
  recurring: Recurring[];
  expenses: Expense[];
}

/**
 * A full copy of the database as one JSON file. It holds every row, including
 * deleted ones, so deletions survive a restore (a deleted recurring payment
 * stays deleted instead of being added again).
 */
export interface Backup {
  format: typeof BACKUP_FORMAT;
  /** The database schema version the rows were saved with. */
  schemaVersion: number;
  /** When the backup was made (ISO instant, UTC). */
  createdAt: string;
  tables: BackupRows;
}

export type BackupProblem = 'not-json' | 'not-a-backup' | 'newer-version' | 'older-version' | 'damaged';

export type ParsedBackup = { ok: true; backup: Backup } | { ok: false; problem: BackupProblem };

/** What a backup holds, for the restore confirmation. */
export interface BackupSummary {
  createdAt: string;
  ledgers: number;
  expenses: number;
  recurring: number;
}

/** The oldest schema version a backup can be restored from. Older ones would need an upgrade step in {@link parseBackup}. */
export const OLDEST_RESTORABLE_VERSION = 4;

type Row = Record<string, unknown>;
const isObject = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown) => typeof value === 'string';
const isNullableString = (value: unknown) => value === null || typeof value === 'string';
const isWholeNumber = (value: unknown) => Number.isSafeInteger(value);

/** The fields every row needs, so a damaged file is caught before anything is replaced. */
function rowIsValid(table: BackupTable, row: Row): boolean {
  if (!isString(row['id']) || !isString(row['updatedAt']) || !isNullableString(row['deletedAt'])) return false;
  switch (table) {
    case 'categories':
      return (
        isString(row['name']) &&
        isWholeNumber(row['sortOrder']) &&
        (row['builtIn'] === undefined || row['builtIn'] === 'subscriptions')
      );
    case 'subcategories':
      return isString(row['categoryId']) && isString(row['name']);
    case 'ledgers':
      return isString(row['name']) && (row['period'] === 'month' || row['period'] === 'year') && typeof row['hidden'] === 'boolean';
    case 'ledgerCategories':
      return isString(row['ledgerId']) && isString(row['categoryId']) && typeof row['archived'] === 'boolean';
    case 'budgets':
      return (
        isString(row['ledgerCategoryId']) &&
        isString(row['startsFrom']) &&
        /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(row['startsFrom'] as string) &&
        isWholeNumber(row['amount']) &&
        (row['amount'] as number) >= 0
      );
    case 'ledgerBudgets':
      return (
        isString(row['ledgerId']) &&
        isString(row['startsFrom']) &&
        /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(row['startsFrom'] as string) &&
        isWholeNumber(row['amount']) &&
        (row['amount'] as number) >= 0 &&
        typeof row['auto'] === 'boolean'
      );
    case 'recurring':
      return (
        isString(row['name']) &&
        isNullableString(row['note']) &&
        (row['kind'] === 'bill' || row['kind'] === 'subscription') &&
        ['month', '3-months', '6-months', 'year'].includes(row['every'] as string) &&
        isString(row['ledgerCategoryId']) &&
        isWholeNumber(row['amount']) &&
        isString(row['startDate']) &&
        isIsoDate(row['startDate'] as string)
      );
    case 'expenses':
      return (
        isString(row['ledgerCategoryId']) &&
        isWholeNumber(row['amount']) &&
        isString(row['date']) &&
        isIsoDate(row['date'] as string)
      );
  }
}

/**
 * Reads a backup file's text and checks it can be restored into a database at
 * `currentVersion`. Nothing is changed if this fails.
 */
export function parseBackup(text: string, currentVersion: number): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'not-json' };
  }
  if (!isObject(data) || data['format'] !== BACKUP_FORMAT) return { ok: false, problem: 'not-a-backup' };

  const version = data['schemaVersion'];
  if (!isWholeNumber(version)) return { ok: false, problem: 'damaged' };
  if ((version as number) > currentVersion) return { ok: false, problem: 'newer-version' };
  if ((version as number) < OLDEST_RESTORABLE_VERSION) return { ok: false, problem: 'older-version' };

  const tables = data['tables'];
  if (!isString(data['createdAt']) || !isObject(tables)) return { ok: false, problem: 'damaged' };
  // Upgrades: version 5 added budgets, which version 4 backups don't have.
  if ((version as number) < 5 && tables['budgets'] === undefined) tables['budgets'] = [];
  // Version 11 added ledger totals; older backups restore with none.
  if ((version as number) < 11 && tables['ledgerBudgets'] === undefined) tables['ledgerBudgets'] = [];
  // Version 6 lets a ledger's category be archived; older ones never are.
  if ((version as number) < 6 && Array.isArray(tables['ledgerCategories'])) {
    for (const row of tables['ledgerCategories']) if (isObject(row) && row['archived'] === undefined) row['archived'] = false;
  }
  // Version 7 puts hidden ledgers under More; older ledgers all start shown.
  if ((version as number) < 7 && Array.isArray(tables['ledgers'])) {
    for (const row of tables['ledgers']) if (isObject(row) && row['hidden'] === undefined) row['hidden'] = false;
  }
  // v8 refreshes old Life defaults; newer backups retain any colour the user chooses.
  if ((version as number) < 8 && currentVersion >= 8 && Array.isArray(tables['categories'])) {
    for (const row of tables['categories']) {
      if (!isObject(row)) continue;
      const colour = lifePaletteV8(row);
      if (colour) row['colour'] = colour;
    }
  }
  // v9 names each recurring payment and updates the Bills and Subscriptions categories.
  if ((version as number) < 9 && currentVersion >= 9) {
    const list = (name: string) => (Array.isArray(tables[name]) ? (tables[name] as unknown[]).filter(isObject) : []);
    upgradeRowsToV9({
      categories: list('categories'),
      subcategories: list('subcategories'),
      ledgerCategories: list('ledgerCategories'),
      recurring: list('recurring'),
    });
  }
  // v10 makes Subscriptions built in and gives payments a note again; see paymentsV10.ts.
  if ((version as number) < 10 && currentVersion >= 10) {
    const list = (name: string) => (Array.isArray(tables[name]) ? (tables[name] as unknown[]).filter(isObject) : []);
    upgradeRowsToV10({ categories: list('categories'), recurring: list('recurring'), expenses: list('expenses') });
  }
  for (const table of BACKUP_TABLES) {
    const rows = tables[table];
    if (!Array.isArray(rows) || !rows.every((row) => isObject(row) && rowIsValid(table, row))) {
      return { ok: false, problem: 'damaged' };
    }
  }
  return { ok: true, backup: { ...(data as unknown as Backup), schemaVersion: currentVersion } };
}

const live = (row: { deletedAt: string | null }) => row.deletedAt === null;

export function summariseBackup(backup: Backup): BackupSummary {
  const { tables } = backup;
  return {
    createdAt: backup.createdAt,
    ledgers: tables.ledgers.filter(live).length,
    expenses: tables.expenses.filter(live).length,
    recurring: tables.recurring.filter(live).length,
  };
}

/** "tally-backup-2026-11-28.json". */
export function backupFileName(date: string): string {
  return `tally-backup-${date}.json`;
}

/** A sentence explaining why a file can't be restored. */
export function describeBackupProblem(problem: BackupProblem): string {
  switch (problem) {
    case 'not-json':
    case 'not-a-backup':
      return "This file isn't a Tally backup.";
    case 'newer-version':
      return 'This backup was made by a newer version of Tally. Update the app, then try again.';
    case 'older-version':
      return 'This backup is from an early test version of Tally and can’t be restored.';
    case 'damaged':
      return 'This backup is damaged or incomplete, so nothing was changed.';
  }
}
