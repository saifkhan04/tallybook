import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { getLastBackupAt } from '../../data/deviceSettings.ts';
import { listRecurring } from '../../data/recurring.ts';
import { describeLastBackup, type IsoDate } from '../../domain/dates.ts';
import { recurringStatus } from '../../domain/recurring.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './SettingsScreen.module.css';

export interface SettingsScreenProps {
  today: IsoDate;
  onOpenBackup: () => void;
  onOpenRecurring: () => void;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Settings. Only rows for what's built so far are shown. */
export function SettingsScreen({ today, onOpenBackup, onOpenRecurring }: SettingsScreenProps) {
  const lastBackup = getLastBackupAt();
  const db = getDatabase();
  const recurring = useLiveQuery(() => listRecurring(db), [db]);
  const running = recurring?.filter((r) => recurringStatus(r, today) !== 'ended') ?? [];
  const bills = running.filter((r) => r.kind === 'bill').length;
  const recurringDetail =
    recurring === undefined ? '' : `${count(bills, 'bill', 'bills')}, ${count(running.length - bills, 'subscription', 'subscriptions')}`;

  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>Settings</h1>

      <section aria-labelledby="settings-budgets">
        <h2 id="settings-budgets" className={styles.groupTitle}>
          Budgets
        </h2>
        <div className={styles.group}>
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
        </div>
      </section>

      <p className={styles.footer}>Tally {__APP_VERSION__} · Amounts in £ (GBP)</p>
    </main>
  );
}
