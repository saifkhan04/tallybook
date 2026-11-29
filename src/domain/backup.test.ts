import { describe, expect, it } from 'vitest';
import { backupFileName, describeBackupProblem, parseBackup, summariseBackup, type Backup } from './backup.ts';

const sync = { ownerId: null, updatedAt: '2026-11-28T09:30:00.000Z', deletedAt: null };

function sample(): Backup {
  return {
    format: 'tally-backup',
    schemaVersion: 6,
    createdAt: '2026-11-28T09:30:00.000Z',
    tables: {
      categories: [{ id: 'c1', name: 'Groceries', icon: 'cart', colour: 'green', sortOrder: 0, archived: false, recurring: null, ...sync }],
      subcategories: [{ id: 's1', categoryId: 'c1', name: 'Supermarket', sortOrder: 0, archived: false, ...sync }],
      ledgers: [
        { id: 'l1', name: 'Everyday', icon: 'wallet', colour: 'indigo', period: 'month', currency: 'GBP', sortOrder: 0, archived: false, ...sync },
      ],
      ledgerCategories: [{ id: 'lc1', ledgerId: 'l1', categoryId: 'c1', sortOrder: 0, archived: false, ...sync }],
      budgets: [{ id: 'b1', ledgerCategoryId: 'lc1', startsFrom: '2026-01', amount: 20000, ...sync }],
      recurring: [],
      expenses: [
        { id: 'e1', ledgerCategoryId: 'lc1', subcategoryId: 's1', amount: 1250, date: '2026-11-20', note: null, recurringId: null, ...sync },
        { id: 'e2', ledgerCategoryId: 'lc1', subcategoryId: null, amount: 300, date: '2026-11-21', note: null, recurringId: null, ...sync, deletedAt: '2026-11-22T10:00:00.000Z' },
      ],
    },
  };
}

const parse = (value: unknown, version = 6) => parseBackup(typeof value === 'string' ? value : JSON.stringify(value), version);
const problem = (value: unknown, version = 6) => {
  const result = parse(value, version);
  return result.ok ? null : result.problem;
};

describe('parseBackup', () => {
  it('accepts a valid backup', () => {
    const result = parse(sample());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.backup.tables.expenses).toHaveLength(2);
  });

  it('rejects files that are not Tally backups', () => {
    expect(problem('not json {')).toBe('not-json');
    expect(problem({ hello: 'world' })).toBe('not-a-backup');
    expect(problem([])).toBe('not-a-backup');
  });

  it('rejects backups from a newer or too old schema', () => {
    expect(problem({ ...sample(), schemaVersion: 7 })).toBe('newer-version');
    expect(problem({ ...sample(), schemaVersion: 3 })).toBe('older-version');
    expect(problem({ ...sample(), schemaVersion: 7 }, 7)).toBeNull();
  });

  it('upgrades a version 4 backup, which has no budgets', () => {
    const old = sample() as unknown as { schemaVersion: number; tables: Record<string, unknown> };
    old.schemaVersion = 4;
    delete old.tables['budgets'];
    for (const lc of old.tables['ledgerCategories'] as Record<string, unknown>[]) delete lc['archived'];
    const result = parse(old);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.schemaVersion).toBe(6);
      expect(result.backup.tables.budgets).toEqual([]);
      expect(result.backup.tables.ledgerCategories[0]!.archived).toBe(false);
    }
  });

  it('upgrades a version 5 backup, whose ledger categories are never archived', () => {
    const old = sample() as unknown as { schemaVersion: number; tables: Record<string, unknown> };
    old.schemaVersion = 5;
    for (const lc of old.tables['ledgerCategories'] as Record<string, unknown>[]) delete lc['archived'];
    const result = parse(old);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.backup.tables.ledgerCategories[0]!.archived).toBe(false);
  });

  it('rejects damaged backups', () => {
    const missingTable = sample() as unknown as { tables: Record<string, unknown> };
    delete missingTable.tables['expenses'];
    expect(problem(missingTable)).toBe('damaged');

    const badAmount = sample();
    badAmount.tables.expenses[0]!.amount = 12.5;
    expect(problem(badAmount)).toBe('damaged');

    const badDate = sample();
    badDate.tables.expenses[0]!.date = '2026-02-30';
    expect(problem(badDate)).toBe('damaged');

    const badBudget = sample();
    badBudget.tables.budgets[0]!.startsFrom = '2026-13';
    expect(problem(badBudget)).toBe('damaged');

    const noId = sample() as unknown as { tables: { ledgers: Record<string, unknown>[] } };
    delete noId.tables.ledgers[0]!['id'];
    expect(problem(noId)).toBe('damaged');

    expect(problem({ ...sample(), createdAt: 7 })).toBe('damaged');
  });
});

describe('summariseBackup', () => {
  it('counts what is not deleted', () => {
    expect(summariseBackup(sample())).toEqual({ createdAt: '2026-11-28T09:30:00.000Z', ledgers: 1, expenses: 1, recurring: 0 });
  });
});

describe('backup helpers', () => {
  it('names the file after the date', () => {
    expect(backupFileName('2026-11-28')).toBe('tally-backup-2026-11-28.json');
  });

  it('explains every problem', () => {
    for (const p of ['not-json', 'not-a-backup', 'newer-version', 'older-version', 'damaged'] as const) {
      expect(describeBackupProblem(p).length).toBeGreaterThan(10);
    }
  });
});
