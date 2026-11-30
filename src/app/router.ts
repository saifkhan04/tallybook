import { useSyncExternalStore } from 'react';

/** The screens the app can show. Sheets (quick add, ledger switcher) open over them. */
export type Screen =
  | { name: 'home' }
  | { name: 'transactions' }
  | { name: 'reports' }
  | { name: 'settings' }
  | { name: 'backup' }
  | { name: 'recurring' }
  | { name: 'budgets' }
  | { name: 'ledgers' }
  /** One ledger, to edit. */
  | { name: 'ledgerEdit'; ledgerId: string }
  | { name: 'categories' }
  /** One category of the shared list, to edit. */
  | { name: 'categoryEdit'; categoryId: string }
  /**
   * One category in a ledger, for a month (or year) given as a period key, or
   * the current one. `from` is the tab it was opened from, where Back returns.
   */
  | { name: 'category'; ledgerCategoryId: string; period: string | null; from: CategoryFrom };

/** Where a category was opened from: home's tiles or Reports. */
export type CategoryFrom = 'home' | 'reports';

/** The URL for each screen. */
export const paths = {
  home: '/',
  transactions: '/transactions',
  reports: '/reports',
  settings: '/settings',
  backup: '/settings/backup',
  recurring: '/settings/recurring',
  budgets: '/settings/budgets',
  ledgers: '/settings/ledgers',
  ledgerEdit: (ledgerId: string) => `/settings/ledgers/${encodeURIComponent(ledgerId)}`,
  categories: '/settings/categories',
  categoryEdit: (categoryId: string) => `/settings/categories/${encodeURIComponent(categoryId)}`,
  category: (ledgerCategoryId: string, period: string, from: CategoryFrom = 'home') =>
    `/category/${encodeURIComponent(ledgerCategoryId)}?period=${encodeURIComponent(period)}${
      from === 'home' ? '' : `&from=${from}`
    }`,
};

const CHANGE = 'tally:navigate';

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener(CHANGE, onChange);
  };
};

// Subpath hosting uses fragment routes so opening or refreshing any screen
// requests the same index.html, without needing server-side route rewrites.
const usesHashRouting = () => import.meta.env.BASE_URL !== '/';
const currentLocation = () => usesHashRouting()
  ? window.location.hash.slice(1) || '/'
  : window.location.pathname + window.location.search;

/** The app's entry address, including its hosting subdirectory. */
export const homeUrl = () => import.meta.env.BASE_URL;

/** Reads the screen from a URL's path and query. Unknown paths show home. */
export function screenFor(location: string): Screen {
  const url = new URL(location, 'http://tally.local');
  if (url.pathname === paths.transactions) return { name: 'transactions' };
  if (url.pathname === paths.reports) return { name: 'reports' };
  if (url.pathname === paths.settings) return { name: 'settings' };
  if (url.pathname === paths.backup) return { name: 'backup' };
  if (url.pathname === paths.recurring) return { name: 'recurring' };
  if (url.pathname === paths.budgets) return { name: 'budgets' };
  if (url.pathname === paths.ledgers) return { name: 'ledgers' };
  const ledgerEdit = /^\/settings\/ledgers\/([^/]+)$/.exec(url.pathname);
  if (ledgerEdit) return { name: 'ledgerEdit', ledgerId: decodeURIComponent(ledgerEdit[1]!) };
  if (url.pathname === paths.categories) return { name: 'categories' };
  const categoryEdit = /^\/settings\/categories\/([^/]+)$/.exec(url.pathname);
  if (categoryEdit) return { name: 'categoryEdit', categoryId: decodeURIComponent(categoryEdit[1]!) };
  const category = /^\/category\/([^/]+)$/.exec(url.pathname);
  if (category) {
    return {
      name: 'category',
      ledgerCategoryId: decodeURIComponent(category[1]!),
      period: url.searchParams.get('period'),
      from: url.searchParams.get('from') === 'reports' ? 'reports' : 'home',
    };
  }
  return { name: 'home' };
}

/** The current screen, from the URL. */
export function useScreen(): Screen {
  const location = useSyncExternalStore(subscribe, currentLocation);
  return screenFor(location);
}

/**
 * Shows another screen by changing the URL (path and query), without
 * reloading. With `replace`, the current history entry is changed instead of
 * a new one added, for moving within a screen (such as its month).
 */
export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (path === currentLocation()) return;
  const url = new URL(usesHashRouting() ? homeUrl() : path, window.location.origin);
  if (usesHashRouting()) {
    // Keep the chosen ledger outside the route, where useLedgerParam reads it.
    url.search = window.location.search;
    url.hash = path;
  }
  if (options.replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  window.dispatchEvent(new Event(CHANGE));
  window.scrollTo({ top: 0 });
}
