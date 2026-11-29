import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { getAppearance, getLastBackupAt, setAppearance, type Appearance } from '../../data/deviceSettings.ts';
import { listCategories } from '../../data/categories.ts';
import { listLedgers } from '../../data/ledgers.ts';
import { exportExpensesCsv, summariseExpenses } from '../../data/export.ts';
import { listRecurring } from '../../data/recurring.ts';
import { csvFileName, describeExport } from '../../domain/csv.ts';
import { describeLastBackup, type IsoDate } from '../../domain/dates.ts';
import { recurringStatus } from '../../domain/recurring.ts';
import { applyAppearance } from '../../ui/appearance.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { saveFile } from '../../ui/saveFile.ts';
import { Sheet } from '../../ui/Sheet.tsx';
import { ERASE_TITLE_ID, EraseSheet } from './EraseSheet.tsx';
import styles from './SettingsScreen.module.css';

export interface SettingsScreenProps {
  today: IsoDate;
  onOpenBackup: () => void;
  onOpenRecurring: () => void;
  onOpenCategories: () => void;
  onOpenLedgers: () => void;
  onOpenBudgets: () => void;
  /** Called after Erase all data, so the app can start again from Welcome. */
  onErased: () => void;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const APPEARANCES: readonly { value: Appearance; label: string; icon: string }[] = [
  { value: 'system', label: 'System', icon: 'phone' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

/** Settings. Only rows for what's built so far are shown. */
export function SettingsScreen({
  today,
  onOpenBackup,
  onOpenRecurring,
  onOpenCategories,
  onOpenLedgers,
  onOpenBudgets,
  onErased,
}: SettingsScreenProps) {
  const lastBackup = getLastBackupAt();
  const db = getDatabase();
  const recurring = useLiveQuery(() => listRecurring(db), [db]);
  const running = recurring?.filter((r) => recurringStatus(r, today) !== 'ended') ?? [];
  const bills = running.filter((r) => r.kind === 'bill').length;
  const recurringDetail =
    recurring === undefined ? '' : `${count(bills, 'bill', 'bills')}, ${count(running.length - bills, 'subscription', 'subscriptions')}`;
  const expenses = useLiveQuery(() => summariseExpenses(db), [db]);
  const ledgerNames = useLiveQuery(async () => (await listLedgers(db)).map((l) => l.name).join(', '), [db]);
  const categoryCount = useLiveQuery(async () => (await listCategories(db)).filter((c) => !c.category.archived).length, [db]);
  const [exporting, setExporting] = useState(false);
  const [exportProblem, setExportProblem] = useState(false);
  const [appearance, setChosenAppearance] = useState(getAppearance);
  // The erase confirmation; its key starts each opening afresh.
  const [erasing, setErasing] = useState({ open: false, key: 0 });
  const closeErase = () => setErasing((current) => ({ ...current, open: false }));

  const chooseAppearance = (choice: Appearance) => {
    setAppearance(choice);
    applyAppearance(choice);
    setChosenAppearance(choice);
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportProblem(false);
    try {
      const csv = await exportExpensesCsv(db);
      await saveFile(new File([csv], csvFileName(today), { type: 'text/csv' }));
    } catch {
      setExportProblem(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>Settings</h1>

      {/* Most used first; Erase all data is the last row on the page. */}
      <section aria-labelledby="settings-appearance">
        <h2 id="settings-appearance" className={styles.groupTitle}>
          Appearance
        </h2>
        <div className={`${styles.group} ${styles.appearance}`}>
          <div role="group" aria-labelledby="settings-appearance" className={styles.segmented}>
            {APPEARANCES.map((option) => (
              <HapticButton
                key={option.value}
                aria-pressed={appearance === option.value}
                className={`${styles.segment} ${appearance === option.value ? styles.segmentOn : ''}`}
                onClick={() => chooseAppearance(option.value)}
              >
                <Icon name={option.icon} size={16} />
                {option.label}
              </HapticButton>
            ))}
          </div>
          <p className={styles.hint}>System follows your iPhone's Light/Dark setting.</p>
        </div>
      </section>

      <section aria-labelledby="settings-budgets">
        <h2 id="settings-budgets" className={styles.groupTitle}>
          Budgets
        </h2>
        <div className={styles.group}>
          <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpenBudgets}>
            <span className={`${styles.rowIcon} ${styles.budgetsIcon}`}>
              <Icon name="target" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Budgets</span>
              <span className={styles.rowDetail}>Each ledger's total and its category budgets</span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
          <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpenLedgers}>
            <span className={`${styles.rowIcon} ${styles.ledgersIcon}`}>
              <Icon name="layers" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Ledgers</span>
              <span className={styles.rowDetail}>{ledgerNames ?? ''}</span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
          <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpenCategories}>
            <span className={`${styles.rowIcon} ${styles.categoriesIcon}`}>
              <Icon name="grid" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Categories</span>
              <span className={styles.rowDetail}>
                {categoryCount === undefined ? '' : `${count(categoryCount, 'category', 'categories')} with their subcategories`}
              </span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
          <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpenRecurring}>
            <span className={`${styles.rowIcon} ${styles.recurringIcon}`}>
              <Icon name="repeat" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Recurring payments</span>
              <span className={styles.rowDetail}>{recurringDetail}</span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
        </div>
      </section>

      <section aria-labelledby="settings-data">
        <h2 id="settings-data" className={styles.groupTitle}>
          Your data
        </h2>
        <div className={styles.group}>
          <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={onOpenBackup}>
            <span className={`${styles.rowIcon} ${styles.backupIcon}`}>
              <Icon name="archive" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Backup and restore</span>
              <span className={styles.rowDetail}>
                {lastBackup ? `Last backup ${describeLastBackup(lastBackup, today)}` : 'No backup yet'}
              </span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
          <HapticButton
            wrapClassName={styles.rowWrap}
            className={styles.row}
            disabled={exporting || !expenses || expenses.count === 0}
            onClick={() => void exportCsv()}
          >
            <span className={`${styles.rowIcon} ${styles.exportIcon}`}>
              <Icon name="upload" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Export (CSV)</span>
              <span className={styles.rowDetail}>
                {exporting
                  ? 'Preparing the file…'
                  : exportProblem
                    ? "Couldn't make the file. Please try again."
                    : expenses
                      ? describeExport(expenses.count, expenses.first, expenses.last)
                      : ''}
              </span>
            </span>
          </HapticButton>
          <HapticButton
            wrapClassName={styles.rowWrap}
            className={styles.row}
            aria-haspopup="dialog"
            onClick={() => setErasing((current) => ({ open: true, key: current.key + 1 }))}
          >
            <span className={`${styles.rowIcon} ${styles.eraseIcon}`}>
              <Icon name="trash" size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>Erase all data</span>
              <span className={styles.rowDetail}>Start again from Welcome</span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
        </div>
      </section>

      <p className={styles.footer}>Tally {__APP_VERSION__} · Amounts in £ (GBP)</p>

      <Sheet open={erasing.open} onClose={closeErase} labelledBy={ERASE_TITLE_ID}>
        <EraseSheet key={erasing.key} today={today} onClose={closeErase} onErased={onErased} />
      </Sheet>
    </main>
  );
}
