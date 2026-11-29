import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, backupFileName, describeBackupProblem, parseBackup, summariseBackup, type Backup } from './backup.ts';

const sync = { ownerId: null, updatedAt: '2026-11-28T09:30:00.000Z', deletedAt: null };

function sample(): Backup {
  return {
    format: 'tally-backup',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: '2026-11-28T09:30:00.000Z',
    tables: {
      categories: [{ id: 'c1', name: 'Groceries', icon: 'cart', colour: 'green', sortOrder: 0, archived: false, ...sync }],
      subcategories: [{ id: 's1', categoryId: 'c1', name: 'Supermarket', sortOrder: 0, archived: false, ...sync }],
      ledgers: [
        { id: 'l1', name: 'Everyday', icon: 'wallet', colour: 'indigo', period: 'month', currency: 'GBP', sortOrder: 0, archived: false, hidden: false, ...sync },
      ],
      ledgerCategories: [{ id: 'lc1', ledgerId: 'l1', categoryId: 'c1', sortOrder: 0, archived: false, ...sync }],
      budgets: [{ id: 'b1', ledgerCategoryId: 'lc1', startsFrom: '2026-01', amount: 20000, ...sync }],
      ledgerBudgets: [{ id: 't1', ledgerId: 'l1', startsFrom: '2026-01', amount: 150000, auto: false, ...sync }],
      recurring: [],
      expenses: [
        { id: 'e1', ledgerCategoryId: 'lc1', subcategoryId: 's1', amount: 1250, date: '2026-11-20', note: null, recurringId: null, ...sync },
        { id: 'e2', ledgerCategoryId: 'lc1', subcategoryId: null, amount: 300, date: '2026-11-21', note: null, recurringId: null, ...sync, deletedAt: '2026-11-22T10:00:00.000Z' },
      ],
    },
  };
}

const parse = (value: unknown, version = CURRENT_SCHEMA_VERSION) => parseBackup(typeof value === 'string' ? value : JSON.stringify(value), version);
const problem = (value: unknown, version = CURRENT_SCHEMA_VERSION) => {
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
    expect(problem({ ...sample(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 })).toBe('newer-version');
    expect(problem({ ...sample(), schemaVersion: 3 })).toBe('older-version');
    expect(problem({ ...sample(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }, CURRENT_SCHEMA_VERSION + 1)).toBeNull();
  });

  it('upgrades a version 4 backup, which has no budgets', () => {
    const old = sample() as unknown as { schemaVersion: number; tables: Record<string, unknown> };
    old.schemaVersion = 4;
    delete old.tables['budgets'];
    for (const lc of old.tables['ledgerCategories'] as Record<string, unknown>[]) delete lc['archived'];
    const result = parse(old);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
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

  it.each([4, 5, 6])('upgrades schema %i backups with all ledgers shown and history preserved', (version) => {
    const old = sample() as unknown as { schemaVersion: number; tables: Record<string, unknown> };
    old.schemaVersion = version;
    for (const row of old.tables['ledgers'] as Record<string, unknown>[]) delete row['hidden'];
    const result = parse(old);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(result.backup.tables.ledgers[0]!.hidden).toBe(false);
      expect(result.backup.tables.expenses).toEqual(sample().tables.expenses);
      expect(result.backup.tables.budgets).toEqual(sample().tables.budgets);
    }
  });

  it.each([undefined, null, 'false', 0])('rejects invalid visibility in a v7 backup: %s', (hidden) => {
    const backup = sample() as unknown as { tables: { ledgers: Record<string, unknown>[] } };
    backup.tables.ledgers[0]!['hidden'] = hidden;
    expect(problem(backup)).toBe('damaged');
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

it.each([4, 5, 6, 7])('refreshes old Life defaults when restoring a v%i backup without changing other data', (version) => {
  const original = sample();
  const base = original.tables.categories[0]!;
  original.schemaVersion = version;
  original.tables.categories = [
    { ...base, name: 'Self care', icon: 'sparkles', colour: 'pink' },
    { ...base, id: 'c2', name: 'Charity', icon: 'heart', colour: 'rose' },
    { ...base, id: 'c3', name: 'Self care', icon: 'sparkles', colour: 'orange' },
    { ...base, id: 'c4', name: 'Personal care', icon: 'sparkles', colour: 'pink' },
    { ...base, id: 'c5', name: 'Charity', icon: 'book', colour: 'rose' },
    { ...base, id: 'c6', name: 'Charity', icon: 'heart', colour: 'rose', deletedAt: sync.updatedAt },
  ];
  const result = parse(original);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.backup.tables).toEqual({
    ...original.tables,
    categories: original.tables.categories.map((row) => ({ ...row, colour: row.id === 'c1' ? 'sky' : row.id === 'c2' ? 'green' : row.colour })),
  });
  expect(result.backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
});

it('keeps a current backup’s chosen pink and rose colours on restore', () => {
  const original = sample();
  original.tables.categories[0] = { ...original.tables.categories[0]!, name: 'Self care', icon: 'sparkles', colour: 'pink' };
  expect(parse(original)).toEqual({ ok: true, backup: original });
});

it('upgrades a version 8 backup, archives old Subscriptions subcategories and makes Subscriptions built in', () => {
  const original = sample();
  const v8 = JSON.parse(JSON.stringify(original)) as Record<string, any>;
  v8['schemaVersion'] = 8;
  v8['tables'].categories = [
    { id: 'c1', name: 'Subscriptions', icon: 'repeat', colour: 'violet', sortOrder: 0, archived: false, recurring: 'subscription', ...sync },
    { id: 'c2', name: 'Bills', icon: 'receipt', colour: 'indigo', sortOrder: 1, archived: false, recurring: 'bill', ...sync },
  ];
  v8['tables'].subcategories = [{ id: 's1', categoryId: 'c1', name: 'iCloud', sortOrder: 0, archived: false, ...sync }];
  v8['tables'].recurring = [
    { id: 'r1', ledgerCategoryId: 'lc1', subcategoryId: 's1', amount: 299, note: null, kind: 'subscription', every: 'month', startDate: '2026-01-26', endDate: null, paused: false, ...sync },
  ];
  const result = parse(v8);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.backup.tables.categories.map((c) => [c.name, 'recurring' in c, c.builtIn])).toEqual([
    ['Subscriptions', false, 'subscriptions'],
    ['Utilities', false, undefined],
  ]);
  expect(result.backup.tables.recurring[0]).toMatchObject({ name: 'iCloud', note: null, kind: 'subscription' });
  expect('subcategoryId' in result.backup.tables.recurring[0]!).toBe(false);
  expect(result.backup.tables.subcategories[0]).toMatchObject({ name: 'iCloud', archived: true, deletedAt: null });
  expect(result.backup.tables.expenses[0]!.subcategoryId).toBe('s1');
});

it('upgrades a version 9 backup: Subscriptions becomes built in and payment names leave expense notes', () => {
  const original = sample();
  const v9 = JSON.parse(JSON.stringify(original)) as Record<string, any>;
  v9['schemaVersion'] = 9;
  v9['tables'].categories.push({ id: 'c2', name: 'Subscriptions', icon: 'tv', colour: 'pink', sortOrder: 1, archived: true, ...sync });
  v9['tables'].recurring = [
    { id: 'r1', name: 'iCloud', ledgerCategoryId: 'lc1', amount: 299, kind: 'subscription', every: 'month', startDate: '2026-01-26', endDate: null, paused: false, ...sync },
  ];
  v9['tables'].expenses.push(
    { id: 'e3', ledgerCategoryId: 'lc1', subcategoryId: null, amount: 299, date: '2026-11-26', note: 'iCloud', recurringId: 'r1', ...sync },
    { id: 'e4', ledgerCategoryId: 'lc1', subcategoryId: null, amount: 299, date: '2026-10-26', note: '2 TB plan', recurringId: 'r1', ...sync },
  );
  const result = parse(v9);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.backup.tables.categories[1]).toMatchObject({ name: 'Subscriptions', builtIn: 'subscriptions', icon: 'repeat', colour: 'violet', archived: false });
  expect(result.backup.tables.categories[0]!.builtIn).toBeUndefined();
  expect(result.backup.tables.recurring[0]!.note).toBeNull();
  expect(result.backup.tables.expenses.map((e) => e.note)).toEqual([null, null, null, '2 TB plan']);
});

it('refuses a backup with an unknown built-in category or a payment note that isn’t text', () => {
  const original = sample();
  const payment = { id: 'r1', name: 'iCloud', note: 5, ledgerCategoryId: 'lc1', amount: 299, kind: 'subscription', every: 'month', startDate: '2026-01-26', endDate: null, paused: false, ...sync };
  expect(problem({ ...original, tables: { ...original.tables, recurring: [payment] } })).toBe('damaged');
  const odd = { ...original.tables.categories[0]!, builtIn: 'bills' };
  expect(problem({ ...original, tables: { ...original.tables, categories: [odd] } })).toBe('damaged');
});

it('restores a version 10 backup with no ledger totals, and refuses a damaged total', () => {
  const original = sample();
  const v10 = JSON.parse(JSON.stringify(original)) as Record<string, any>;
  v10['schemaVersion'] = 10;
  delete v10['tables'].ledgerBudgets;
  const result = parse(v10);
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.backup.tables.ledgerBudgets).toEqual([]);
  const damaged = { ...original.tables.ledgerBudgets[0]!, auto: 'yes' };
  expect(problem({ ...original, tables: { ...original.tables, ledgerBudgets: [damaged] } })).toBe('damaged');
});

it('refuses a backup whose payment has no name or an unknown frequency', () => {
  const original = sample();
  const payment = { id: 'r1', ledgerCategoryId: 'lc1', amount: 299, note: null, kind: 'subscription', every: 'month', startDate: '2026-01-26', endDate: null, paused: false, ...sync };
  expect(problem({ ...original, tables: { ...original.tables, recurring: [{ ...payment }] } })).toBe('damaged');
  expect(problem({ ...original, tables: { ...original.tables, recurring: [{ ...payment, name: 'iCloud', every: 'fortnight' }] } })).toBe('damaged');
  expect(parse({ ...original, tables: { ...original.tables, recurring: [{ ...payment, name: 'iCloud', every: '6-months' }] } }).ok).toBe(true);
});
