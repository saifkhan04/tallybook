import { useEffect } from 'react';

/** Where the Appearance setting is saved on this device: 'system', 'light' or 'dark'. */
export const THEME_KEY = 'tally.theme';

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

/**
 * Keeps `data-theme` in step with the iPhone's Light/Dark setting while the app
 * is open, unless Light or Dark was picked. The first value is set before the
 * page draws, by the inline script in index.html.
 */
export function useSystemTheme(): void {
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const apply = () => {
      const saved = savedTheme();
      if (saved === 'light' || saved === 'dark') return;
      document.documentElement.dataset['theme'] = query.matches ? 'dark' : 'light';
    };
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
}
