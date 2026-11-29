/**
 * Settings kept on this device only, in the browser's local storage. Reads
 * and writes never throw: storage can be unavailable (private browsing, cleared
 * site data), and these settings are conveniences, not data.
 */

const LAST_BACKUP_KEY = 'tally.lastBackupAt';

/** When a backup was last saved on this device (ISO instant), or null if never. */
export function getLastBackupAt(): string | null {
  try {
    return window.localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function setLastBackupAt(instant: string): void {
  try {
    window.localStorage.setItem(LAST_BACKUP_KEY, instant);
  } catch {
    // Not saved; the Settings row just won't show the time.
  }
}

const budgetPromptKey = (ledgerId: string) => `tally.budgetPromptHidden.${ledgerId}`;

/** Whether "No budget yet" was dismissed with Not now for a ledger on this device. */
export function isBudgetPromptHidden(ledgerId: string): boolean {
  try {
    return window.localStorage.getItem(budgetPromptKey(ledgerId)) === '1';
  } catch {
    return false;
  }
}

export function hideBudgetPrompt(ledgerId: string): void {
  try {
    window.localStorage.setItem(budgetPromptKey(ledgerId), '1');
  } catch {
    // Not saved; the prompt shows again next time.
  }
}

/** Forgets every ledger's Not now, for Erase all data. Appearance and the last backup time stay. */
export function clearBudgetPrompts(): void {
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i));
    for (const key of keys) if (key?.startsWith(budgetPromptKey(''))) window.localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was saved there either.
  }
}

/** The Appearance setting: follow the iPhone, or always light or dark. */
export type Appearance = 'system' | 'light' | 'dark';

/** Also read by the script in index.html, which sets the theme before the first paint. */
export const APPEARANCE_KEY = 'tally.theme';

export function getAppearance(): Appearance {
  try {
    const saved = window.localStorage.getItem(APPEARANCE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function setAppearance(appearance: Appearance): void {
  try {
    if (appearance === 'system') window.localStorage.removeItem(APPEARANCE_KEY);
    else window.localStorage.setItem(APPEARANCE_KEY, appearance);
  } catch {
    // Not saved; the choice still applies until the app is closed.
  }
}

const HOME_PERIOD_KEY = 'tally.homePeriod';

/**
 * The month (or year) last chosen on Home, for a ledger. Kept in session
 * storage: iOS may reload the app after it has been in the background, and
 * this brings the reader back to the same month, while closing the app
 * fully starts again on the current one.
 */
export function getHomePeriod(): { ledgerId: string; key: string } | null {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(HOME_PERIOD_KEY) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return null;
    const { ledgerId, key } = saved as Record<string, unknown>;
    if (typeof ledgerId !== 'string' || typeof key !== 'string' || !/^\d{4}(-\d{2})?$/.test(key)) return null;
    return { ledgerId, key };
  } catch {
    return null;
  }
}

export function setHomePeriod(period: { ledgerId: string; key: string }): void {
  try {
    window.sessionStorage.setItem(HOME_PERIOD_KEY, JSON.stringify(period));
  } catch {
    // Not saved; after a reload Home just shows the current month.
  }
}
