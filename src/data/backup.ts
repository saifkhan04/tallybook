import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  backupFileName,
  parseBackup,
  type Backup,
  type ParsedBackup,
} from '../domain/backup.ts';
import { toIsoDate } from '../domain/dates.ts';
import type { TallyDatabase } from './db.ts';

const tablesOf = (db: TallyDatabase) => BACKUP_TABLES.map((name) => db.table(name));

/** Copies every row of every table, deleted ones included, in one consistent read. */
export async function createBackup(db: TallyDatabase, now: Date): Promise<Backup> {
  return db.transaction('r', tablesOf(db), async () => {
    const [categories, subcategories, ledgers, ledgerCategories, budgets, ledgerBudgets, recurring, expenses] = await Promise.all([
      db.categories.toArray(),
      db.subcategories.toArray(),
      db.ledgers.toArray(),
      db.ledgerCategories.toArray(),
      db.budgets.toArray(),
      db.ledgerBudgets.toArray(),
      db.recurring.toArray(),
      db.expenses.toArray(),
    ]);
    return {
      format: BACKUP_FORMAT,
      schemaVersion: db.verno,
      createdAt: now.toISOString(),
      tables: { categories, subcategories, ledgers, ledgerCategories, budgets, ledgerBudgets, recurring, expenses },
    };
  });
}

/** A backup of everything as a file named for today, ready to share or save. */
export async function createBackupFile(db: TallyDatabase, now: Date): Promise<{ file: File; createdAt: string }> {
  const backup = await createBackup(db, now);
  const file = new File([JSON.stringify(backup)], backupFileName(toIsoDate(now)), { type: 'application/json' });
  return { file, createdAt: backup.createdAt };
}

/** Checks a backup file's text against this database's schema version. */
export function readBackup(db: TallyDatabase, text: string): ParsedBackup {
  return parseBackup(text, db.verno);
}

/**
 * Replaces everything in the database with the backup's rows, all at once:
 * if anything fails, nothing changes.
 */
export async function restoreBackup(db: TallyDatabase, backup: Backup): Promise<void> {
  await db.transaction('rw', tablesOf(db), async () => {
    for (const name of BACKUP_TABLES) await db.table(name).clear();
    for (const name of BACKUP_TABLES) await db.table(name).bulkAdd(backup.tables[name]);
  });
}
