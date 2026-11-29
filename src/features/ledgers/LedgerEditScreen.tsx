import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type KeyboardEvent } from 'react';
import { addCategoryToLedger } from '../../data/categories.ts';
import { getDatabase } from '../../data/db.ts';
import {
  archiveLedger,
  deleteLedger,
  getLedgerEditView,
  LedgerChangeError,
  removeCategoryFromLedger,
  reorderLedgerCategories,
  restoreCategoryToLedger,
  runningPaymentNames,
  restoreLedger,
  updateLedger,
  type LedgerFields,
} from '../../data/ledgerSettings.ts';
import { describeNameProblem } from '../../domain/category.ts';
import type { IsoDate } from '../../domain/dates.ts';
import { CATEGORY_COLOURS, type Category, type Id, type LedgerCategory, type Period } from '../../domain/model.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { MenuChip } from '../../ui/MenuChip.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { ReorderList } from '../../ui/ReorderList.tsx';
import styles from './LedgerSettings.module.css';

export interface LedgerEditScreenProps {
  ledgerId: Id;
  today: IsoDate;
  onBack: () => void;
  /** Shows a message with Undo, after taking a category out. */
  onUndoable: (message: string, undo: () => Promise<void>) => void;
  /** Opens the New category sheet, ready to add it to this ledger. */
  onNewCategory: (ledgerId: Id) => void;
  /** Opens the Move category sheet. */
  onMoveCategory: (ledgerCategoryId: Id) => void;
  /** After archiving, so the app can go back to the list with Undo. */
  onArchived: (ledgerId: Id, name: string) => void;
  /** After deleting one never used; `stamp` undoes it. */
  onDeleted: (ledgerId: Id, name: string, stamp: string) => void;
}

const NEW_CATEGORY = '__new';
const PERIODS: readonly { value: Period; label: string }[] = [
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

/** Why a change was refused, in words. */
function describe(error: unknown): string {
  if (!(error instanceof LedgerChangeError)) return "Couldn't save. Please try again.";
  switch (error.problem) {
    case 'recurring-running': {
      const payments = error.count === 1 ? '1 recurring payment' : `${error.count} recurring payments`;
      return `There's still ${payments} running. End or delete ${error.count === 1 ? 'it' : 'them'} first, in Settings › Recurring payments.`;
    }
    case 'last-visible-ledger':
      return 'Keep at least one ledger in the switcher.';
    case 'last-ledger':
      return "It's the only ledger in use, so it has to stay.";
    case 'in-use':
      return 'It has expenses now, so it can be archived but not deleted.';
    case 'period-fixed':
      return 'The period is fixed once a ledger has spending or budgets.';
    case 'not-found':
      return 'This ledger no longer exists.';
    default:
      return describeNameProblem(error.problem, 'ledger');
  }
}

const blurOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === 'Enter') event.currentTarget.blur();
};

/**
 * One ledger: its name, icon, colour and period, and which categories it has,
 * in its own order. Every change saves at once.
 */
export function LedgerEditScreen({
  ledgerId,
  today,
  onBack,
  onUndoable,
  onNewCategory,
  onMoveCategory,
  onArchived,
  onDeleted,
}: LedgerEditScreenProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getLedgerEditView(db, ledgerId), [db, ledgerId]);
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ where: 'details' | 'categories' | 'archive'; text: string } | null>(null);
  const back = (
    <div className={styles.topBar}>
      <HapticButton className={styles.back} onClick={onBack}>
        <Icon name="chevron-left" size={20} strokeWidth={2.5} />
        Ledgers
      </HapticButton>
    </div>
  );
  if (view === undefined) return <main className={styles.screen}>{back}</main>;

  const { ledger, categories, otherCategories, usage, periodFixed } = view;
  const unused = usage.expenses + usage.recurring === 0;
  const uses = [
    ...(usage.expenses > 0 ? [usage.expenses === 1 ? '1 expense' : `${usage.expenses.toLocaleString('en-GB')} expenses`] : []),
    ...(usage.recurring > 0 ? [usage.recurring === 1 ? '1 recurring payment' : `${usage.recurring} recurring payments`] : []),
  ].join(' and ');
  const problemAt = (where: NonNullable<typeof problem>['where']) =>
    problem?.where === where && (
      <p className={styles.problem} role="alert">
        {problem.text}
      </p>
    );

  const change = async (changes: Partial<LedgerFields>) => {
    try {
      await updateLedger(db, ledgerId, changes, new Date());
      setProblem(null);
      return true;
    } catch (error) {
      setProblem({ where: 'details', text: describe(error) });
      return false;
    }
  };

  const saveName = async () => {
    if (name === null || name === ledger.name) return;
    if (await change({ name })) setName(null);
  };

  const takeOut = async (ledgerCategory: LedgerCategory, category: Category) => {
    // Payments still running there end with it: say which, and let it be called off.
    const running = await runningPaymentNames(db, ledgerCategory.id, today);
    const list = running.length <= 1 ? (running[0] ?? '') : `${running.slice(0, -1).join(', ')} and ${running.at(-1)}`;
    if (
      running.length > 0 &&
      !window.confirm(
        `Take ${category.name} out of ${ledger.name}?\n\n${list} still ${running.length === 1 ? 'adds payments' : 'add payments'} here. This ends ${running.length === 1 ? 'it' : 'them'}; past expenses stay. To keep ${running.length === 1 ? 'it' : 'them'}, move ${running.length === 1 ? 'it' : 'each'} to another category first.`,
      )
    ) {
      return;
    }
    try {
      const { snapshots, endedPayments } = await removeCategoryFromLedger(db, ledgerCategory.id, today, new Date());
      setProblem(null);
      onUndoable(`${category.name} taken out of ${ledger.name}`, () =>
        restoreCategoryToLedger(db, ledgerCategory.id, snapshots, new Date(), endedPayments),
      );
    } catch (error) {
      setProblem({ where: 'categories', text: describe(error) });
    }
  };

  const archive = async () => {
    try {
      await archiveLedger(db, ledgerId, today, new Date());
      onArchived(ledgerId, ledger.name);
    } catch (error) {
      setProblem({ where: 'archive', text: describe(error) });
    }
  };

  const remove = async () => {
    try {
      const stamp = await deleteLedger(db, ledgerId, new Date());
      onDeleted(ledgerId, ledger.name, stamp);
    } catch (error) {
      setProblem({ where: 'archive', text: describe(error) });
    }
  };

  return (
    <main key={ledgerId} className={styles.screen} style={categoryStyle(ledger.colour)}>
      {back}

      {ledger.archived && (
        <p className={styles.archivedBanner}>
          Archived: not in the ledger switcher or quick add. Its spending stays in Reports and Transactions.
        </p>
      )}

      <section className={`${styles.card} ${styles.padded}`} aria-label="Name, icon and colour">
        <div className={styles.nameRow}>
          <span className={styles.bigIcon}>
            <Icon name={ledger.icon} size={28} />
          </span>
          <label className={styles.field}>
            Name
            <input
              className={styles.input}
              value={name ?? ledger.name}
              maxLength={60}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={blurOnEnter}
            />
          </label>
        </div>
        <p className={styles.label}>Icon</p>
        <IconPicker label="Icon" value={ledger.icon} colour={ledger.colour} onChange={(icon) => void change({ icon })} />
        <p className={styles.label}>Colour</p>
        <ColourPicker
          label="Colour"
          colours={CATEGORY_COLOURS}
          value={ledger.colour}
          onChange={(colour) => void change({ colour })}
        />
        <p id="ledger-period" className={styles.label}>
          Budget period
        </p>
        <div role="radiogroup" aria-labelledby="ledger-period" className={styles.segmented}>
          {PERIODS.map((option) => {
            const on = option.value === ledger.period;
            return (
              <HapticButton
                key={option.value}
                role="radio"
                aria-checked={on}
                disabled={periodFixed && !on}
                className={`${styles.segment} ${on ? styles.segmentOn : ''}`}
                onClick={() => void change({ period: option.value })}
              >
                {option.label}
              </HapticButton>
            );
          })}
        </div>
        <p className={styles.hint}>
          {periodFixed
            ? `Fixed, because ${ledger.name} has spending or budgets, which are kept by ${ledger.period === 'month' ? 'month' : 'year'}.`
            : 'Monthly: a budget for each month. Yearly: one budget for January to December.'}
        </p>
      </section>
      {problemAt('details')}

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Categories</h2>
        <span className={styles.sectionNote}>Drag to reorder</span>
      </div>
      <div className={styles.card}>
        <ReorderList
          items={categories}
          getKey={(c) => c.ledgerCategory.id}
          handleLabel={(c) => `Move ${c.category.name}`}
          onReorder={(ids) => void reorderLedgerCategories(db, ids, new Date())}
          renderItem={({ ledgerCategory, category }) => (
            <div className={styles.catRow}>
              <HapticButton
                className={styles.remove}
                aria-label={`Take ${category.name} out of ${ledger.name}`}
                onClick={() => void takeOut(ledgerCategory, category)}
              >
                <span className={styles.removeDot}>
                  <Icon name="minus" size={14} strokeWidth={3.5} />
                </span>
              </HapticButton>
              <HapticButton
                wrapClassName={styles.moveCategoryWrap}
                className={styles.moveCategory}
                aria-label={`Move ${category.name} to another ledger`}
                disabled={ledger.archived}
                onClick={() => onMoveCategory(ledgerCategory.id)}
              >
                <CategoryIcon icon={category.icon} colour={category.colour} size="small" />
                <span className={styles.catName}>{category.name}</span>
                <Icon name="chevron-right" size={14} className={styles.chevron} />
              </HapticButton>
            </div>
          )}
        />
        <div className={styles.addCategory}>
          <span className={styles.remove} aria-hidden="true">
            <span className={`${styles.removeDot} ${styles.addDot}`}>
              <Icon name="plus" size={14} strokeWidth={3.5} />
            </span>
          </span>
          <MenuChip
            label="Add a category"
            value=""
            shown="Add a category"
            options={[
              { value: '', label: 'Choose a category' },
              ...otherCategories.map((c) => ({ value: c.id, label: c.name })),
              { value: NEW_CATEGORY, label: 'New category…' },
            ]}
            onChange={(value) => {
              if (value === NEW_CATEGORY) onNewCategory(ledgerId);
              else if (value) void addCategoryToLedger(db, value, ledgerId, new Date());
            }}
          />
        </div>
      </div>
      {problemAt('categories')}
      <p className={styles.hint}>
        {ledger.archived ? 'Bring this ledger back to move its categories. ' : 'Tap a category to move it to another ledger. '}
        Taking one out with − keeps its past spending here: it still shows in earlier months and in Reports.
      </p>

      <div className={`${styles.card} ${styles.after}`}>
        {ledger.archived ? (
          <HapticButton
            wrapClassName={styles.rowWrap}
            className={`${styles.dangerRow} ${styles.restoreRow}`}
            onClick={() => void restoreLedger(db, ledgerId, new Date())}
          >
            <Icon name="archive" size={20} />
            Bring back {ledger.name}
          </HapticButton>
        ) : (
          <HapticButton wrapClassName={styles.rowWrap} className={styles.dangerRow} onClick={() => void archive()}>
            <Icon name="archive" size={20} />
            Archive {ledger.name}
          </HapticButton>
        )}
        {/* Delete is always there, greyed out once the ledger has spending. */}
        <HapticButton
          wrapClassName={styles.rowWrap}
          className={styles.dangerRow}
          disabled={!unused}
          aria-description={unused ? undefined : `It has ${uses}, so it can't be deleted`}
          onClick={() => void remove()}
        >
          <Icon name="trash" size={20} />
          Delete {ledger.name}
        </HapticButton>
      </div>
      {problemAt('archive')}
      <p className={styles.hint}>
        {ledger.archived
          ? 'Bringing it back returns it to the ledger switcher and quick add.'
          : 'Archiving takes it out of the ledger switcher and quick add; its history stays.'}{' '}
        {unused ? 'It has never been used, so it can also be deleted for good.' : `It has ${uses}, so it can't be deleted.`}
      </p>
    </main>
  );
}
