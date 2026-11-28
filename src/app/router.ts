import { useSyncExternalStore } from 'react';

/** The screens the app can show. Sheets (quick add, ledger switcher) open over them. */
export type Route = '/' | '/settings' | '/settings/backup';

const ROUTES: readonly Route[] = ['/', '/settings', '/settings/backup'];
const CHANGE = 'tally:navigate';

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGE, onChange);
  };
};

const currentPath = () => window.location.pathname;

/** The current screen, from the URL path. Unknown paths show home. */
export function useRoute(): Route {
  const path = useSyncExternalStore(subscribe, currentPath);
  return ROUTES.find((route) => route === path) ?? '/';
}

/**
 * Shows another screen by changing the URL path, without reloading. Query
 * parameters such as `?ledger=` are kept for home and dropped elsewhere.
 */
export function navigate(route: Route): void {
  if (route === currentPath()) return;
  const url = new URL(window.location.href);
  url.pathname = route;
  if (route !== '/') url.search = '';
  window.history.pushState(null, '', url);
  window.dispatchEvent(new Event(CHANGE));
  window.scrollTo({ top: 0 });
}
