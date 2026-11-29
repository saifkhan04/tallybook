import { useLiveQuery } from 'dexie-react-hooks';
import { getDatabase } from '../../data/db.ts';
import { listLedgerItems, type LedgerListItem } from '../../data/ledgerSettings.ts';
import type { IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPounds } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ReorderList } from '../../ui/ReorderList.tsx';
import styles from './LedgerSettings.module.css';
import { LedgerVisibilityMark } from './LedgerVisibilityMark.tsx';
import { useLedgerSwitcherEdits } from './useLedgerSwitcherEdits.ts';

export interface LedgersScreenProps {
  today: IsoDate;
  onBack: () => void;
  onOpen: (ledgerId: Id) => void;
  /** Opens the New ledger sheet. */
  onNew: () => void;
}

function describe({ ledger, categoryCount, budget }: LedgerListItem): string {
  const period = ledger.period === 'month' ? 'Monthly' : 'Yearly';
  const categories = categoryCount === 1 ? '1 category' : `${categoryCount} categories`;
  const each = ledger.period === 'month' ? 'a month' : 'a year';
  return `${period} · ${categories} · ${budget > 0 ? `${formatPounds(budget)} ${each}` : 'no budget'}`;
}

/** Every ledger, in the order the ledger switcher shows them (drag to change it), grouped by switcher visibility and archive status. */
export function LedgersScreen({ today, onBack, onOpen, onNew }: LedgersScreenProps) {
  const db = getDatabase();
  const items = useLiveQuery(() => listLedgerItems(db, today), [db, today]);
  const { toggle, reorder, saving, problem, orderReset } = useLedgerSwitcherEdits(db);
  if (!items) return null;

  const active = items.filter((i) => !i.ledger.archived);
  const shown = active.filter((i) => !i.ledger.hidden);
  const hidden = active.filter((i) => i.ledger.hidden);
  const archived = items.filter((i) => i.ledger.archived);
  const row = (item: LedgerListItem) => (
    <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={() => onOpen(item.ledger.id)}>
      <CategoryIcon icon={item.ledger.icon} colour={item.ledger.colour} />
      <span className={styles.rowText}>
        <span className={styles.rowName}>{item.ledger.name}</span>
        <span className={styles.rowDetail}>{describe(item)}</span>
      </span>
      <span className={styles.chevron}>
        <Icon name="chevron-right" size={16} strokeWidth={2.5} />
      </span>
    </HapticButton>
  );

  const editableRow = (item: LedgerListItem) => {
    const { ledger } = item;
    const lastShown = !ledger.hidden && shown.length === 1;
    return (
      <div className={styles.visibilityRow}>
        <HapticButton
          className={styles.visibility}
          role="checkbox"
          aria-label={`Show ${ledger.name} in the switcher`}
          aria-checked={!ledger.hidden}
          aria-describedby={lastShown ? 'settings-ledger-visibility-hint' : undefined}
          disabled={saving || lastShown}
          onClick={() => void toggle(ledger)}
        >
          <LedgerVisibilityMark shown={!ledger.hidden} />
        </HapticButton>
        {row(item)}
      </div>
    );
  };

  return (
    <main className={styles.screen}>
      <div className={styles.topBar}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Settings
        </HapticButton>
        <HapticButton className={styles.add} aria-label="New ledger" onClick={onNew}>
          <Icon name="plus" size={24} strokeWidth={2.5} />
        </HapticButton>
      </div>
      <h1 className={styles.title}>Ledgers</h1>
      <p className={styles.caption}>
        Tap a ledger to edit it. Tick to show it in the switcher, or drag to reorder within each list.
        <span id="settings-ledger-visibility-hint"> Keep at least one ledger ticked.</span>
      </p>
      {problem && <p role="alert" className={styles.problem}>{problem}</p>}
      {[{ title: 'In the switcher', rows: shown }, { title: 'Under More ledgers', rows: hidden }].map(({ title, rows }) =>
        rows.length > 0 && (
          <section key={title} aria-label={title}>
            <h2 className={`${styles.sectionTitle} ${styles.groupTitle}`}>{title}</h2>
            <div className={styles.card}>
              <ReorderList
                key={orderReset}
                items={rows}
                getKey={(i) => i.ledger.id}
                handleLabel={(i) => `Move ${i.ledger.name}`}
                onReorder={reorder}
                renderItem={editableRow}
              />
            </div>
          </section>
        ),
      )}
      {archived.length > 0 && (
        <section aria-label="Archived">
          <h2 className={`${styles.sectionTitle} ${styles.groupTitle}`}>Archived</h2>
          <div className={styles.card}>
            <ul className={`${styles.list} ${styles.muted}`}>
              {archived.map((item) => (
                <li key={item.ledger.id}>{row(item)}</li>
              ))}
            </ul>
          </div>
          <p className={`${styles.hint} ${styles.after}`}>
            Archived ledgers leave the ledger switcher and quick add. Their spending stays in Reports and Transactions.
          </p>
        </section>
      )}
    </main>
  );
}
