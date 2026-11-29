import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { spentThisPeriod } from '../../data/expenses.ts';
import { listLedgers } from '../../data/ledgers.ts';
import type { IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { periodContaining } from '../../domain/period.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './LedgerSwitcher.module.css';

export const LEDGER_SWITCHER_TITLE_ID = 'ledger-switcher-title';

export interface LedgerSwitcherProps {
  currentLedgerId: Id;
  today: IsoDate;
  onChoose: (ledgerId: Id) => void;
  onClose: () => void;
  /** Opens the New ledger sheet in place of this one. */
  onNewLedger: () => void;
}

/** The ledger switcher sheet: every ledger with what it has spent this month or year. */
export function LedgerSwitcher({ currentLedgerId, today, onChoose, onClose, onNewLedger }: LedgerSwitcherProps) {
  const db = getDatabase();
  const ledgers = useLiveQuery(() => listLedgers(db), [db]);
  const spent = useLiveQuery(() => (ledgers ? spentThisPeriod(db, ledgers, today) : undefined), [db, ledgers, today]);

  return (
    <div className={styles.switcher}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <h1 id={LEDGER_SWITCHER_TITLE_ID} className={styles.title}>
          Ledgers
        </h1>
        <HapticButton aria-label="Close" className={styles.close} onClick={onClose}>
          <span className={styles.closeCircle}>
            <Icon name="x" size={16} strokeWidth={2.5} />
          </span>
        </HapticButton>
      </header>

      <ul className={styles.list}>
        {ledgers?.map((ledger) => {
          const current = ledger.id === currentLedgerId;
          const total = spent?.get(ledger.id);
          return (
            <li key={ledger.id}>
              <HapticButton
                wrapClassName={styles.rowWrap}
                className={styles.row}
                aria-current={current ? 'true' : undefined}
                onClick={() => onChoose(ledger.id)}
              >
                <CategoryIcon icon={ledger.icon} colour={ledger.colour} />
                <span className={styles.text}>
                  <span className={styles.name}>{ledger.name}</span>
                  <span className={styles.period}>{periodContaining(ledger.period, today).label}</span>
                </span>
                <span className={styles.spent}>{total === undefined ? '' : `${formatPence(total)} spent`}</span>
                <span className={`${styles.check} ${current ? styles.checkOn : ''}`}>
                  <Icon name="check" size={20} strokeWidth={3} />
                </span>
              </HapticButton>
            </li>
          );
        })}
      </ul>
      <HapticButton wrapClassName={styles.rowWrap} className={styles.newLedger} onClick={onNewLedger}>
        <span className={styles.newIcon} aria-hidden="true">
          <Icon name="plus" size={20} strokeWidth={2.5} />
        </span>
        New ledger
      </HapticButton>
    </div>
  );
}
