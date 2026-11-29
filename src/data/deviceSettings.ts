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
