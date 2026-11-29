// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_TABLES, CURRENT_SCHEMA_VERSION, summariseBackup } from '../domain/backup.ts';
import { createBackup, readBackup, restoreBackup } from './backup.ts';
import { TallyDatabase } from './db.ts';
import { addExpense } from './expenses.ts';
import { newId } from './ids.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import { setLedgerHidden } from './ledgerSettings.ts';
import { addRecurring } from './recurring.ts';
import { seedIfEmpty } from './seed.ts';

const now = new Date('2026-11-28T09:30:00Z');
let source: TallyDatabase;
let target: TallyDatabase;

beforeEach(async () => {
  source = new TallyDatabase(`test-${newId()}`);
  target = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(source, now);
});

afterEach(async () => {
  await source.delete();
  await target.delete();
});

async function addSampleData(db: TallyDatabase) {
  const [everyday] = await listLedgers(db);
  const view = (await getLedgerView(db, everyday!.id))!;
  const byName = (name: string) => view.categories.find((c) => c.category.name === name)!;
  const base = { subcategoryId: null, note: null };
  const kept = await addExpense(db, { ...base, ledgerCategoryId: byName('Groceries').ledgerCategory.id, amount: 1234, date: '2026-11-20' }, now);
  const gone = await addExpense(db, { ...base, ledgerCategoryId: byName('Dining').ledgerCategory.id, amount: 999, date: '2026-11-21' }, now);
  await db.expenses.update(gone.id, { deletedAt: now.toISOString() });
  await addRecurring(
    db,
    { ...base, name: 'Rent', kind: 'bill', ledgerCategoryId: byName('Home & utilities').ledgerCategory.id, amount: 5000, every: 'month', startDate: '2026-11-01', endDate: null },
    '2026-11-28',
    now,
  );
  return { kept, gone };
}

const sortById = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));

describe('backup and restore', () => {
  it('saves with the schema version the database is on', () => {
    expect(source.verno).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('restores every row, deleted ones included, through a JSON file', async () => {
    const { gone } = await addSampleData(source);
    const travel = (await listLedgers(source)).find((l) => l.name === 'Travel')!;
    await setLedgerHidden(source, travel.id, true, now);
    const backup = await createBackup(source, now);
    expect(backup).toMatchObject({ format: 'tally-backup', schemaVersion: CURRENT_SCHEMA_VERSION, createdAt: now.toISOString() });

    const parsed = readBackup(target, JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await restoreBackup(target, parsed.backup);

    for (const table of BACKUP_TABLES) {
      expect(sortById(await target.table(table).toArray())).toEqual(sortById(await source.table(table).toArray()));
    }
    expect((await target.ledgers.get(travel.id))!.hidden).toBe(true);
    expect((await target.expenses.get(gone.id))?.deletedAt).toBe(now.toISOString());
    expect(summariseBackup(parsed.backup)).toEqual({ createdAt: now.toISOString(), ledgers: 4, expenses: 2, recurring: 1 });
  });

  it('replaces what was there before', async () => {
    await seedIfEmpty(target, now);
    const { kept } = await addSampleData(target);
    const backup = await createBackup(source, now);

    await restoreBackup(target, backup);

    expect(await target.expenses.count()).toBe(0);
    expect(await target.expenses.get(kept.id)).toBeUndefined();
    expect(sortById(await target.ledgers.toArray())).toEqual(sortById(await source.ledgers.toArray()));
  });

  it('changes nothing when the rows cannot be saved', async () => {
    await seedIfEmpty(target, now);
    const { kept } = await addSampleData(target);
    const backup = await createBackup(source, now);
    const [first] = backup.tables.ledgers;
    backup.tables.ledgers.push({ ...first! }); // the same id twice can't be added

    await expect(restoreBackup(target, backup)).rejects.toThrow();

    expect(await target.expenses.get(kept.id)).toBeDefined();
    expect(await target.ledgers.count()).toBe(4);
  });
});
