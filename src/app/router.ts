import { useSyncExternalStore } from 'react';

/** The screens the app can show. Sheets (quick add, ledger switcher) open over them. */
export type Screen =
  | { name: 'home' }
  | { name: 'transactions' }
  | { name: 'settings' }
  | { name: 'backup' }
  | { name: 'recurring' }
  /** One category in a ledger, for a month (or year) given as a period key, or the current one. */
  | { name: 'category'; ledgerCategoryId: string; period: string | null };

/** The URL for each screen. */
export const paths = {
  home: '/',
  transactions: '/transactions',
  settings: '/settings',
  backup: '/settings/backup',
  recurring: '/settings/recurring',
  category: (ledgerCategoryId: string, period: string) =>
    `/category/${encodeURIComponent(ledgerCategoryId)}?period=${encodeURIComponent(period)}`,
};

const CHANGE = 'tally:navigate';

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGE, onChange);
  };
};

const currentLocation = () => window.location.pathname + window.location.search;

/** Reads the screen from a URL's path and query. Unknown paths show home. */
export function screenFor(location: string): Screen {
  const url = new URL(location, 'http://tally.local');
  if (url.pathname === paths.transactions) return { name: 'transactions' };
  if (url.pathname === paths.settings) return { name: 'settings' };
  if (url.pathname === paths.backup) return { name: 'backup' };
  if (url.pathname === paths.recurring) return { name: 'recurring' };
  const category = /^\/category\/([^/]+)$/.exec(url.pathname);
  if (category) {
    return {
      name: 'category',
      ledgerCategoryId: decodeURIComponent(category[1]!),
      period: url.searchParams.get('period'),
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
  const url = new URL(path, window.location.origin);
  if (options.replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  window.dispatchEvent(new Event(CHANGE));
  window.scrollTo({ top: 0 });
}
