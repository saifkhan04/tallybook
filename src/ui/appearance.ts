/** The page colour of each theme, for the browser's bar colour (matches `--page` in tokens.css). */
const PAGE_COLOUR = { light: '#f4f3fa', dark: '#100e24' } as const;

const systemIsDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

/**
 * Shows the app in light or dark: the chosen one, or the iPhone's own setting
 * for 'system'. The browser's bar colour follows, so a forced theme doesn't
 * keep the system one's colour.
 */
export function applyAppearance(appearance: 'system' | 'light' | 'dark'): void {
  const theme = appearance === 'system' ? (systemIsDark() ? 'dark' : 'light') : appearance;
  document.documentElement.dataset['theme'] = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    // Each tag's own colour is for its media query; a forced theme uses its colour on both.
    meta.dataset['original'] ??= meta.content;
    meta.content = appearance === 'system' ? meta.dataset['original'] : PAGE_COLOUR[theme];
  }
}
