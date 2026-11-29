// @vitest-environment node
import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '../domain/backup.ts';
import { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';

it.each([1, 2, 3, 4, 5, 6])('upgrades schema %i with every existing ledger shown and history intact', async (version) => {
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

it('upgrades v7 Life defaults once, preserving customisations, visibility and financial history', async () => {
  const name = `test-${newId()}`;
  const old = new Dexie(name);
  old.version(7).stores({
    categories: 'id, sortOrder, updatedAt',
    subcategories: 'id, categoryId, updatedAt',
    ledgers: 'id, sortOrder, updatedAt',
    ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
    expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
    recurring: 'id, ledgerCategoryId, updatedAt',
    budgets: 'id, ledgerCategoryId, updatedAt',
  });
  const sync = { ownerId: null, updatedAt: '2026-11-01T10:00:00.000Z', deletedAt: null };
  const category = { id: 'self', name: 'Self care', icon: 'sparkles', colour: 'pink', sortOrder: 0, archived: false, recurring: null, ...sync };
  const categories = [
    category,
    { ...category, id: 'charity', name: 'Charity', icon: 'heart', colour: 'rose' },
    { ...category, id: 'custom-colour', colour: 'orange' },
    { ...category, id: 'custom-icon', icon: 'book' },
    { ...category, id: 'custom-name', name: 'Personal care' },
    { ...category, id: 'deleted', deletedAt: sync.updatedAt },
    { ...category, id: 'gifts', name: 'Gifts', icon: 'gift', colour: 'rose' },
    { ...category, id: 'subs', name: 'Subscriptions', icon: 'repeat', colour: 'violet', recurring: 'subscription' },
  ];
  const ledger = { id: 'life', name: 'Life', icon: 'heart', colour: 'violet', period: 'year', currency: 'GBP', sortOrder: 1, archived: false, hidden: true, ...sync };
  const lc = { id: 'lc', ledgerId: 'life', categoryId: 'self', sortOrder: 0, archived: false, ...sync };
  const expense = { id: 'expense', ledgerCategoryId: 'lc', subcategoryId: null, amount: 2500, date: '2026-10-12', note: 'Sample purchase', recurringId: null, ...sync };
  const budget = { id: 'budget', ledgerCategoryId: 'lc', amount: 50000, startsFrom: '2026', ...sync };
  const upgraded = new TallyDatabase(name);
  try {
    await old.table('categories').bulkAdd(categories);
    await old.table('ledgers').add(ledger);
    await old.table('ledgerCategories').add(lc);
    await old.table('expenses').add(expense);
    await old.table('budgets').add(budget);
    old.close();
    await upgraded.open();
    expect(upgraded.verno).toBe(8);
    for (const row of categories) {
      expect(await upgraded.categories.get(row.id)).toEqual({ ...row, colour: row.id === 'self' ? 'sky' : row.id === 'charity' ? 'green' : row.colour });
    }
    expect(await upgraded.ledgers.get('life')).toEqual(ledger);
    expect(await upgraded.ledgerCategories.get('lc')).toEqual(lc);
    expect(await upgraded.expenses.get('expense')).toEqual(expense);
    expect(await upgraded.budgets.get('budget')).toEqual(budget);
    // A later choice of an old default must not be changed again on reopening.
    await upgraded.categories.update('self', { colour: 'pink' });
    upgraded.close();
    await upgraded.open();
    expect((await upgraded.categories.get('self'))!.colour).toBe('pink');
  } finally {
    old.close();
    await upgraded.delete();
  }
});
