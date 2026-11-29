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

it('upgrades v7 Giving defaults once, preserving customisations, visibility and financial history', async () => {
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
    { ...category, id: 'gifts', name: 'Partner', icon: 'gift', colour: 'rose' },
    { ...category, id: 'subs', name: 'Subscriptions', icon: 'repeat', colour: 'violet', recurring: 'subscription' },
  ];
  const ledger = { id: 'life', name: 'Giving', icon: 'heart', colour: 'violet', period: 'year', currency: 'GBP', sortOrder: 1, archived: false, hidden: true, ...sync };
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
    expect(upgraded.verno).toBe(11);
    for (const { recurring: _type, ...row } of categories) {
      expect(await upgraded.categories.get(row.id)).toEqual({
        ...row,
        colour: row.id === 'self' ? 'sky' : row.id === 'charity' ? 'green' : row.colour,
        // v9: categories lose their type; Subscriptions keeps its name. v10 makes it built in.
        name: row.id === 'subs' ? 'Subscriptions' : row.name,
        ...(row.id === 'subs' ? { builtIn: 'subscriptions' } : {}),
      });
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

it('upgrades version 8 payments and archives old Subscriptions subcategories', async () => {
  const name = `test-${newId()}`;
  const old = new Dexie(name);
  old.version(8).stores({
    categories: 'id, sortOrder, updatedAt',
    subcategories: 'id, categoryId, updatedAt',
    ledgers: 'id, sortOrder, updatedAt',
    ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
    expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
    recurring: 'id, ledgerCategoryId, updatedAt',
    budgets: 'id, ledgerCategoryId, updatedAt',
  });
  const sync = { ownerId: null, updatedAt: '2026-11-01T10:00:00.000Z', deletedAt: null };
  const category = { icon: 'receipt', colour: 'indigo', sortOrder: 0, archived: false, ...sync };
  const lc = { ledgerId: 'everyday', sortOrder: 0, archived: false, ...sync };
  const rule = {
    subcategoryId: null,
    amount: 1000,
    kind: 'subscription',
    every: 'month',
    startDate: '2026-01-01',
    endDate: null,
    paused: false,
    ...sync,
  };
  const upgraded = new TallyDatabase(name);
  try {
    await old.table('categories').bulkAdd([
      { ...category, id: 'bills', name: 'Bills', recurring: 'bill' },
      { ...category, id: 'subs', name: 'Subscriptions', recurring: 'subscription' },
      { ...category, id: 'dining', name: 'Dining', recurring: null },
      { ...category, id: 'old-subs', name: 'Subscriptions', recurring: 'subscription', deletedAt: sync.updatedAt },
    ]);
    await old.table('subcategories').bulkAdd([
      { id: 'netflix', categoryId: 'subs', name: 'Netflix', sortOrder: 0, archived: false, ...sync },
      { id: 'cafes', categoryId: 'dining', name: 'Cafés', sortOrder: 0, archived: false, ...sync },
    ]);
    await old.table('ledgerCategories').bulkAdd([
      { ...lc, id: 'lc-bills', categoryId: 'bills' },
      { ...lc, id: 'lc-subs', categoryId: 'subs' },
    ]);
    await old.table('recurring').bulkAdd([
      { ...rule, id: 'r-note', ledgerCategoryId: 'lc-bills', kind: 'bill', note: '  Rent  ' },
      { ...rule, id: 'r-sub', ledgerCategoryId: 'lc-subs', subcategoryId: 'netflix', note: null },
      { ...rule, id: 'r-bare', ledgerCategoryId: 'lc-subs', note: null },
    ]);
    await old.table('expenses').add({ id: 'paid', ledgerCategoryId: 'lc-subs', subcategoryId: 'netflix', amount: 1000,
      date: '2026-10-01', note: 'Past payment', recurringId: 'r-sub', ...sync });
    old.close();
    await upgraded.open();
    expect(upgraded.verno).toBe(11);

    const categories = Object.fromEntries((await upgraded.categories.toArray()).map((c) => [c.id, c]));
    expect(categories['bills']!.name).toBe('Utilities');
    expect(categories['subs']!.name).toBe('Subscriptions');
    expect(categories['dining']!.name).toBe('Dining');
    // A deleted one keeps its old name, so it never clashes with the live one.
    expect(categories['old-subs']!.name).toBe('Subscriptions');
    expect(Object.values(categories).some((c) => 'recurring' in c)).toBe(false);

    const payments = Object.fromEntries((await upgraded.recurring.toArray()).map((r) => [r.id, r]));
    expect(payments['r-note']).toMatchObject({ name: 'Rent', kind: 'bill' });
    expect(payments['r-sub']).toMatchObject({ name: 'Netflix', kind: 'subscription' });
    // No note or subcategory: named after its category as it was.
    expect(payments['r-bare']!.name).toBe('Subscriptions');
    // v10 gives each payment an empty note.
    expect(Object.values(payments).every((r) => r.note === null && !('subcategoryId' in r))).toBe(true);
    expect(categories['subs']!.builtIn).toBe('subscriptions');
    expect(categories['old-subs']!.builtIn).toBeUndefined();
    expect(await upgraded.subcategories.get('netflix')).toMatchObject({ name: 'Netflix', archived: true, deletedAt: null });
    expect(await upgraded.subcategories.get('cafes')).toMatchObject({ archived: false });
    expect((await upgraded.expenses.get('paid'))!.subcategoryId).toBe('netflix');
  } finally {
    old.close();
    await upgraded.delete();
  }
});

it("doesn't rename Bills when a category already has the new name", async () => {
  const name = `test-${newId()}`;
  const old = new Dexie(name);
  old.version(8).stores({
    categories: 'id, sortOrder, updatedAt',
    subcategories: 'id, categoryId, updatedAt',
    ledgers: 'id, sortOrder, updatedAt',
    ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
    expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
    recurring: 'id, ledgerCategoryId, updatedAt',
    budgets: 'id, ledgerCategoryId, updatedAt',
  });
  const sync = { ownerId: null, updatedAt: '2026-11-01T10:00:00.000Z', deletedAt: null };
  const category = { icon: 'receipt', colour: 'indigo', sortOrder: 0, archived: false, recurring: null, ...sync };
  const upgraded = new TallyDatabase(name);
  try {
    await old.table('categories').bulkAdd([
      { ...category, id: 'bills', name: 'Bills', recurring: 'bill' },
      { ...category, id: 'mine', name: 'uTiLiTiEs' },
    ]);
    old.close();
    await upgraded.open();
    expect((await upgraded.categories.get('bills'))!.name).toBe('Bills');
    expect((await upgraded.categories.get('mine'))!.name).toBe('uTiLiTiEs');
  } finally {
    old.close();
    await upgraded.delete();
  }
});

it('upgrades version 9: Subscriptions becomes built in, and payment names leave the notes of what they added', async () => {
  const name = `test-${newId()}`;
  const old = new Dexie(name);
  old.version(9).stores({
    categories: 'id, sortOrder, updatedAt',
    subcategories: 'id, categoryId, updatedAt',
    ledgers: 'id, sortOrder, updatedAt',
    ledgerCategories: 'id, ledgerId, categoryId, updatedAt',
    expenses: 'id, date, ledgerCategoryId, [ledgerCategoryId+date], recurringId, updatedAt',
    recurring: 'id, ledgerCategoryId, updatedAt',
    budgets: 'id, ledgerCategoryId, updatedAt',
  });
  const sync = { ownerId: null, updatedAt: '2026-11-01T10:00:00.000Z', deletedAt: null };
  const expense = { ledgerCategoryId: 'lc-subs', subcategoryId: null, amount: 1099, recurringId: 'netflix', ...sync };
  const upgraded = new TallyDatabase(name);
  try {
    await old.table('categories').bulkAdd([
      { id: 'subs', name: 'Subscriptions', icon: 'tv', colour: 'pink', sortOrder: 0, archived: true, ...sync },
      { id: 'dining', name: 'Dining', icon: 'utensils', colour: 'amber', sortOrder: 1, archived: false, ...sync },
    ]);
    await old.table('recurring').add({
      id: 'netflix', name: 'Netflix', kind: 'subscription', ledgerCategoryId: 'lc-subs', amount: 1099, every: 'month',
      startDate: '2026-09-08', endDate: null, paused: false, ...sync,
    });
    await old.table('expenses').bulkAdd([
      { ...expense, id: 'e1', date: '2026-09-08', note: 'Netflix' },
      { ...expense, id: 'e2', date: '2026-10-08', note: 'Family plan' },
      { ...expense, id: 'e3', date: '2026-10-09', note: 'Netflix', recurringId: null },
    ]);
    old.close();
    await upgraded.open();
    expect(upgraded.verno).toBe(11);
    expect(await upgraded.categories.get('subs')).toMatchObject({ builtIn: 'subscriptions', icon: 'repeat', colour: 'violet', archived: false });
    expect((await upgraded.categories.get('dining'))!.builtIn).toBeUndefined();
    expect((await upgraded.recurring.get('netflix'))!.note).toBeNull();
    expect((await upgraded.expenses.bulkGet(['e1', 'e2', 'e3'])).map((e) => e!.note)).toEqual([null, 'Family plan', 'Netflix']);
  } finally {
    old.close();
    await upgraded.delete();
  }
});
