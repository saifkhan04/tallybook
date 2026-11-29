import { useRef, useState } from 'react';
import { createBackupFile, readBackup, restoreBackup } from '../../data/backup.ts';
import { getDatabase } from '../../data/db.ts';
import { getLastBackupAt, setLastBackupAt } from '../../data/deviceSettings.ts';
import { describeBackupProblem, summariseBackup, type Backup } from '../../domain/backup.ts';
import { describeLastBackup, type IsoDate } from '../../domain/dates.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { canShareFiles, saveFile } from '../../ui/saveFile.ts';
import { Sheet, SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './BackupScreen.module.css';

export interface BackupScreenProps {
  today: IsoDate;
  onBack: () => void;
  /** Opened from Welcome, before there's any data: Back returns there and there's nothing to back up. */
  fromWelcome?: boolean;
  /** Called after a restore, so the app can start again from the restored data. */
  onRestored: () => void;
}

const RESTORE_TITLE_ID = 'restore-title';

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;

/** Back up everything to a file, or replace everything with a backup file. */
export function BackupScreen({ today, onBack, fromWelcome = false, onRestored }: BackupScreenProps) {
  const db = getDatabase();
  const fileInput = useRef<HTMLInputElement>(null);
  const [lastBackup, setLastBackup] = useState(getLastBackupAt);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The chosen backup stays set while the confirmation slides away, so its content doesn't vanish mid-slide.
  const [pending, setPending] = useState<Backup | null>(null);
  const [confirming, setConfirming] = useState(false);

  const backUp = async () => {
    setBusy('backup');
    setMessage(null);
    try {
      const { file, createdAt } = await createBackupFile(db, new Date());
      if (await saveFile(file)) {
        setLastBackupAt(createdAt);
        setLastBackup(createdAt);
      }
    } catch {
      setMessage("Couldn't make the backup. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    const parsed = readBackup(db, await file.text());
    if (parsed.ok) {
      setPending(parsed.backup);
      setConfirming(true);
    } else {
      setMessage(describeBackupProblem(parsed.problem));
    }
  };

  const restore = async () => {
    if (!pending) return;
    setBusy('restore');
    try {
      await restoreBackup(db, pending);
      onRestored();
    } catch {
      setConfirming(false);
      setBusy(null);
      setMessage("Couldn't restore the backup, so nothing was changed.");
    }
  };

  const summary = pending ? summariseBackup(pending) : null;

  return (
    <main className={styles.screen}>
      <header className={styles.header}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          {fromWelcome ? 'Welcome' : 'Settings'}
        </HapticButton>
        <h1 className={styles.title}>Backup and restore</h1>
      </header>

      {!fromWelcome && (
        <HapticButton
          wrapClassName={styles.cardWrap}
          className={styles.card}
          disabled={busy !== null}
          onClick={() => void backUp()}
        >
          <span className={`${styles.cardIcon} ${styles.backUpIcon}`}>
            <Icon name="upload" size={22} />
          </span>
          <span className={styles.cardText}>
            <span className={styles.cardTitle}>{busy === 'backup' ? 'Backing up…' : 'Back up now'}</span>
            <span className={styles.cardDetail}>
              Saves every ledger, expense and recurring payment to one file. Keep it in Files or iCloud Drive.
            </span>
            <span className={styles.cardStatus}>
              {lastBackup ? `Last backup ${describeLastBackup(lastBackup, today)}` : 'No backup yet'}
            </span>
            {!canShareFiles() && (
              <span className={styles.cardHint}>
                On this test server the file opens in a preview: tap More, then Save to Files.
              </span>
            )}
          </span>
        </HapticButton>
      )}

      <HapticButton
        wrapClassName={styles.cardWrap}
        className={styles.card}
        disabled={busy !== null}
        onClick={() => fileInput.current?.click()}
      >
        <span className={`${styles.cardIcon} ${styles.restoreIcon}`}>
          <Icon name="download" size={22} />
        </span>
        <span className={styles.cardText}>
          <span className={styles.cardTitle}>Restore from a backup</span>
          <span className={styles.cardDetail}>
            Choose a backup file. You’ll see what’s in it before anything changes.
          </span>
        </span>
      </HapticButton>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className={styles.fileInput}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void chooseFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      {message && (
        <p className={styles.message} role="alert">
          {message}
        </p>
      )}

      <Sheet open={confirming} onClose={() => busy === null && setConfirming(false)} labelledBy={RESTORE_TITLE_ID}>
        {summary && (
          <div className={styles.confirm}>
            <div {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
              <h1 id={RESTORE_TITLE_ID} className={styles.confirmTitle}>
                Restore this backup?
              </h1>
              <p className={styles.confirmMade}>Made {describeLastBackup(summary.createdAt, today)}</p>
            </div>
            <ul className={styles.counts}>
              <li>{plural(summary.ledgers, 'ledger', 'ledgers')}</li>
              <li>{plural(summary.expenses, 'expense', 'expenses')}</li>
              <li>{plural(summary.recurring, 'recurring payment', 'recurring payments')}</li>
            </ul>
            <p className={styles.warning}>
              Everything on this iPhone is replaced with the backup. Back up first if you might want today’s data
              back.
            </p>
            <HapticButton
              wrapClassName={styles.buttonWrap}
              className={styles.replace}
              disabled={busy !== null}
              onClick={() => void restore()}
            >
              {busy === 'restore' ? 'Restoring…' : 'Replace my data'}
            </HapticButton>
            <HapticButton
              wrapClassName={styles.buttonWrap}
              className={styles.cancel}
              disabled={busy !== null}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </HapticButton>
          </div>
        )}
      </Sheet>
    </main>
  );
}
