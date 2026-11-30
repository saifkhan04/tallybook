import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { homeUrl, navigate, paths, screenFor, useScreen } from './router.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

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

describe('GitHub Pages navigation', () => {
  it('keeps routes, category parameters and the chosen ledger under the app base', () => {
    vi.stubEnv('BASE_URL', '/tallybook/');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', '/tallybook/?ledger=chosen');
    const { result } = renderHook(useScreen);
    expect(result.current).toEqual({ name: 'home' });
    expect(homeUrl()).toBe('/tallybook/');

    act(() => navigate(paths.category('lc 1', '2026-11', 'reports')));
    expect(window.location.pathname).toBe('/tallybook/');
    expect(window.location.search).toBe('?ledger=chosen');
    expect(window.location.hash).toBe('#/category/lc%201?period=2026-11&from=reports');
    expect(result.current).toEqual({ name: 'category', ledgerCategoryId: 'lc 1', period: '2026-11', from: 'reports' });

    act(() => navigate(paths.backup, { replace: true }));
    expect(window.location.pathname).toBe('/tallybook/');
    expect(window.location.hash).toBe('#/settings/backup');
    expect(result.current).toEqual({ name: 'backup' });
  });

  it('reads a direct screen link and follows browser hash and history changes', () => {
    vi.stubEnv('BASE_URL', '/tallybook/');
    window.history.replaceState(null, '', '/tallybook/#/transactions');
    const { result } = renderHook(useScreen);
    expect(result.current).toEqual({ name: 'transactions' });

    act(() => {
      window.history.replaceState(null, '', '/tallybook/#/reports');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current).toEqual({ name: 'reports' });

    act(() => {
      window.history.replaceState(null, '', '/tallybook/#/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current).toEqual({ name: 'settings' });
  });
});
