import { useEffect } from 'react';
import { getAppearance } from '../data/deviceSettings.ts';
import { applyAppearance } from '../ui/appearance.ts';

/**
 * Applies the Appearance setting, and keeps the theme in step with the
 * iPhone's Light/Dark setting while the app is open when it's set to System.
 * The first theme is set before the page draws, by the script in index.html.
 */
export function useSystemTheme(): void {
  useEffect(() => {
    applyAppearance(getAppearance());
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const apply = () => {
      if (getAppearance() === 'system') applyAppearance('system');
    };
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
}
