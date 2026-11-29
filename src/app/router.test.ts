import { describe, expect, it } from 'vitest';
import { paths, screenFor } from './router.ts';

describe('screenFor', () => {
  it('reads each screen from its URL', () => {
    expect(screenFor('/')).toEqual({ name: 'home' });
    expect(screenFor('/?ledger=abc')).toEqual({ name: 'home' });
    expect(screenFor('/transactions')).toEqual({ name: 'transactions' });
    expect(screenFor('/reports')).toEqual({ name: 'reports' });
    expect(screenFor('/settings')).toEqual({ name: 'settings' });
    expect(screenFor('/settings/backup')).toEqual({ name: 'backup' });
    expect(screenFor('/settings/recurring')).toEqual({ name: 'recurring' });
    expect(screenFor('/settings/ledgers')).toEqual({ name: 'ledgers' });
    expect(screenFor(paths.ledgerEdit('l 1'))).toEqual({ name: 'ledgerEdit', ledgerId: 'l 1' });
    expect(screenFor('/settings/categories')).toEqual({ name: 'categories' });
    expect(screenFor(paths.categoryEdit('c 1'))).toEqual({ name: 'categoryEdit', categoryId: 'c 1' });
    expect(screenFor('/somewhere-else')).toEqual({ name: 'home' });
  });

  it('round-trips a category and its period', () => {
    expect(screenFor(paths.category('lc-1', '2026-10'))).toEqual({
      name: 'category',
      ledgerCategoryId: 'lc-1',
      period: '2026-10',
      from: 'home',
    });
    expect(screenFor(paths.category('lc-1', '2026', 'reports'))).toEqual({
      name: 'category',
      ledgerCategoryId: 'lc-1',
      period: '2026',
      from: 'reports',
    });
    expect(screenFor('/category/lc-1')).toEqual({ name: 'category', ledgerCategoryId: 'lc-1', period: null, from: 'home' });
  });
});
