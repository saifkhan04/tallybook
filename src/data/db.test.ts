// @vitest-environment node
import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '../domain/backup.ts';
import { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';

it.each([1, 2, 3, 4, 5, 6])('upgrades schema %i to v7 with every existing ledger shown and history intact', async (version) => {
  const name = `test-${newId()}`;
  const old = new Dexie(name);
  old.version(version).stores({
    categories: 'id, sortOrder, updatedAt',
    subcategories: 'id, categoryId, updatedAt',
    ledgers: 'id, sortOrder, updatedAt',
    ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
    expenses: `id, date, ledgerCategoryId, [ledgerCategoryId+date], ${version >= 2 ? 'recurringId, ' : ''}updatedAt`,
    ...(version >= 2 ? { recurring: 'id, ledgerCategoryId, updatedAt' } : {}),
    ...(version >= 5 ? { budgets: 'id, ledgerCategoryId, updatedAt' } : {}),
  });
  const sync = { ownerId: null, updatedAt: '2026-11-01T10:00:00.000Z', deletedAt: null };
  const ledger = { id: 'l1', name: 'Custom', icon: 'wallet', colour: 'rose', period: 'month', currency: 'GBP', sortOrder: 5, archived: false, ...sync };
  const category = { id: 'c1', name: 'Sample food', icon: 'cart', colour: 'green', sortOrder: 0, recurring: null, archived: false, ...sync };
  const lc = { id: 'lc1', ledgerId: 'l1', categoryId: 'c1', sortOrder: 0, ...(version >= 6 ? { archived: true } : {}), ...sync };
  const expense = { id: 'e1', ledgerCategoryId: 'lc1', subcategoryId: null, amount: 1234, date: '2026-10-12', note: 'Sample', recurringId: null, ...sync };
  const budget = { id: 'b1', ledgerCategoryId: 'lc1', amount: 5000, startsFrom: '2026-01', ...sync };
  const upgraded = new TallyDatabase(name);
  try {
    await old.table('ledgers').bulkAdd([
      ledger,
      { ...ledger, id: 'l2', name: 'Archived', archived: true },
      { ...ledger, id: 'l3', name: 'Deleted', deletedAt: sync.updatedAt },
    ]);
    await old.table('categories').add(category);
    await old.table('ledgerCategories').add(lc);
    await old.table('expenses').add(expense);
    if (version >= 5) await old.table('budgets').add(budget);
    old.close();

    await upgraded.open();
    expect(upgraded.verno).toBe(CURRENT_SCHEMA_VERSION);
    const ledgers = await upgraded.ledgers.toArray();
    expect(ledgers.every((l) => l.hidden === false)).toBe(true);
    expect(await upgraded.ledgers.get('l1')).toMatchObject({ ...ledger, colour: version < 4 ? 'indigo' : 'rose', hidden: false });
    expect(await upgraded.ledgers.get('l2')).toMatchObject({ archived: true, hidden: false });
    expect(await upgraded.ledgers.get('l3')).toMatchObject({ deletedAt: sync.updatedAt, hidden: false });
    expect(await upgraded.expenses.get('e1')).toEqual(expense);
    expect(await upgraded.ledgerCategories.get('lc1')).toMatchObject({ archived: version >= 6 });
    if (version >= 5) expect(await upgraded.budgets.get('b1')).toEqual(budget);
  } finally {
    old.close();
    await upgraded.delete();
  }
});
