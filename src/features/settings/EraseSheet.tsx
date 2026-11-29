import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { createBackupFile } from '../../data/backup.ts';
import { getDatabase } from '../../data/db.ts';
import { clearBudgetPrompts, getLastBackupAt, setLastBackupAt } from '../../data/deviceSettings.ts';
import { eraseAllData, getEraseSummary } from '../../data/erase.ts';
import { describeLastBackup, describeMonthRange, type IsoDate } from '../../domain/dates.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { saveFile } from '../../ui/saveFile.ts';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './EraseSheet.module.css';

export const ERASE_TITLE_ID = 'erase-title';

export interface EraseSheetProps {
  today: IsoDate;
  onClose: () => void;
  /** Called once everything is erased, so the app can start again from Welcome. */
  onErased: () => void;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/**
 * Confirms Erase all data: lists what goes, says when the last backup was made
 * with a Back up button beside it, then erases everything on this device.
 */
export function EraseSheet({ today, onClose, onErased }: EraseSheetProps) {
  const db = getDatabase();
  const summary = useLiveQuery(() => getEraseSummary(db), [db]);
  const [lastBackup, setLastBackup] = useState(getLastBackupAt);
  const [backedUp, setBackedUp] = useState(false);
  const [busy, setBusy] = useState<'backup' | 'erase' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const backUp = async () => {
    setBusy('backup');
    setProblem(null);
    try {
      const { file, createdAt } = await createBackupFile(db, new Date());
      if (await saveFile(file)) {
        setLastBackupAt(createdAt);
        setLastBackup(createdAt);
        setBackedUp(true);
      }
    } catch {
      setProblem("Couldn't make the backup. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const erase = async () => {
    setBusy('erase');
    setProblem(null);
    try {
      await eraseAllData(db);
      clearBudgetPrompts();
      onErased();
    } catch {
      setProblem("Couldn't erase your data. Nothing was changed.");
      setBusy(null);
    }
  };

  if (!summary) return null;

  const items = [
    { icon: 'layers', what: count(summary.ledgers, 'ledger', 'ledgers'), detail: 'with their budgets' },
    {
      icon: 'list',
      what: count(summary.expenses, 'expense', 'expenses'),
      detail:
        summary.firstExpense && summary.lastExpense ? describeMonthRange(summary.firstExpense, summary.lastExpense) : '',
    },
    { icon: 'repeat', what: count(summary.recurring, 'recurring payment', 'recurring payments'), detail: '' },
    { icon: 'grid', what: count(summary.categories, 'category', 'categories'), detail: 'and their subcategories' },
  ];

  return (
    <div className={styles.sheet}>
      <div className={styles.top} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <span className={styles.badge}>
          <Icon name="trash" size={26} />
        </span>
        <h1 id={ERASE_TITLE_ID} className={styles.title}>
          Erase all data?
        </h1>
        <p className={styles.lead}>This removes everything below from this iPhone. Then Tally starts again from Welcome.</p>
      </div>

      <ul className={styles.items}>
        {items.map((item) => (
          <li key={item.icon} className={styles.item}>
            <Icon name={item.icon} size={18} />
            <span className={styles.what}>{item.what}</span>
            {item.detail && <span className={styles.detail}>{item.detail}</span>}
          </li>
        ))}
      </ul>

      {backedUp ? (
        <p className={`${styles.backup} ${styles.saved}`}>
          <Icon name="check" size={20} strokeWidth={2.5} />
          <span className={styles.backupText}>
            <strong>Backed up just now.</strong> Restore it any time from Welcome.
          </span>
        </p>
      ) : (
        <div className={styles.backup}>
          <Icon name="alert" size={20} />
          <span className={styles.backupText}>
            {lastBackup ? (
              <>
                <strong>Last backup {describeLastBackup(lastBackup, today)}.</strong> Anything added since then is lost.
              </>
            ) : (
              <>
                <strong>No backup yet.</strong> Without one, this data can’t be brought back.
              </>
            )}
          </span>
          <HapticButton className={styles.backUp} disabled={busy !== null} onClick={() => void backUp()}>
            {busy === 'backup' ? 'Backing up…' : 'Back up'}
          </HapticButton>
        </div>
      )}

      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}

      <HapticButton
        wrapClassName={styles.buttonWrap}
        className={styles.erase}
        disabled={busy !== null}
        onClick={() => void erase()}
      >
        {busy === 'erase' ? 'Erasing…' : 'Erase all data'}
      </HapticButton>
      <HapticButton wrapClassName={styles.buttonWrap} className={styles.cancel} disabled={busy !== null} onClick={onClose}>
        Cancel
      </HapticButton>
      <p className={styles.footnote}>This can’t be undone.</p>
    </div>
  );
}
