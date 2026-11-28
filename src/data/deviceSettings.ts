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
