import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type KeyboardEvent } from 'react';
import {
  addSubcategory,
  archiveCategory,
  CategoryChangeError,
  deleteCategory,
  getCategoryEditView,
  removeSubcategory,
  renameSubcategory,
  reorderSubcategories,
  restoreCategory,
  restoreSubcategory,
  updateCategory,
  type ArchiveSnapshot,
  type CategoryFields,
} from '../../data/categories.ts';
import { getDatabase } from '../../data/db.ts';
import { paymentsUsingSubcategory } from '../../data/recurring.ts';
import { describeNameProblem } from '../../domain/category.ts';
import type { IsoDate } from '../../domain/dates.ts';
import { CATEGORY_COLOURS, type Id, type Subcategory } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { describeDay, everyAdverb, KIND_LABELS, recurringTotals } from '../../domain/recurring.ts';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { ReorderList } from '../../ui/ReorderList.tsx';
import styles from './Categories.module.css';

export interface CategoryEditScreenProps {
  categoryId: Id;
  today: IsoDate;
  onBack: () => void;
  /** Shows a message with Undo, after removing a subcategory. */
  onUndoable: (message: string, undo: () => Promise<void>) => void;
  /** After archiving, so the app can go back to the list with Undo; `snapshot` is what it replaced. */
  onArchived: (categoryId: Id, name: string, snapshot: ArchiveSnapshot) => void;
  /** Adds a bill or subscription in this category. */
  onAddPayment: (categoryId: Id) => void;
  /** Opens one of its bills or subscriptions. */
  onOpenPayment: (recurringId: Id) => void;
  /** After deleting one never used; `stamp` undoes it. */
  onDeleted: (categoryId: Id, name: string, stamp: string) => void;
}

/** Why a change was refused, in words. */
function describe(error: unknown, what: 'category' | 'subcategory'): string {
  if (!(error instanceof CategoryChangeError)) return "Couldn't save. Please try again.";
  if (error.problem === 'not-found') return 'This category no longer exists.';
  if (error.problem === 'in-use') return 'It has expenses now, so it can be archived but not deleted.';
  return describeNameProblem(error.problem, what);
}

const blurOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === 'Enter') event.currentTarget.blur();
};

/**
 * One category of the shared list. Every change saves at once: name (when
 * the field is left), icon, colour and its subcategories.
 */
export function CategoryEditScreen({
  categoryId,
  today,
  onBack,
  onUndoable,
  onArchived,
  onDeleted,
  onAddPayment,
  onOpenPayment,
}: CategoryEditScreenProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getCategoryEditView(db, categoryId, today), [db, categoryId, today]);
  const [name, setName] = useState<string | null>(null);
  const [newSub, setNewSub] = useState('');
  const [problem, setProblem] = useState<{ where: 'name' | 'subs' | 'archive'; text: string } | null>(null);
  if (view === undefined) {
    return (
      <main className={styles.screen}>
        <div className={styles.topBar}>
          <HapticButton className={styles.back} onClick={onBack}>
            <Icon name="chevron-left" size={20} strokeWidth={2.5} />
            Categories
          </HapticButton>
        </div>
      </main>
    );
  }

  const { category, subcategories, ledgers, usage, payments } = view;
  const totals = recurringTotals(
    payments.map((p) => p.recurring),
    today,
  );
  const totalsText = [
    ...(totals.monthly.total > 0 ? [`${formatPence(totals.monthly.total)} a month`] : []),
    ...(totals.yearly > 0 ? [`${formatPence(totals.yearly)} a year`] : []),
  ].join(' · ');
  const names = (list: readonly string[]) =>
    list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  // A category never used can be deleted; one with spending can only be archived, to keep its history.
  const unused = usage.expenses + usage.recurring === 0;
  const uses = [
    ...(usage.expenses > 0 ? [usage.expenses === 1 ? '1 expense' : `${usage.expenses.toLocaleString('en-GB')} expenses`] : []),
    ...(usage.recurring > 0 ? [usage.recurring === 1 ? '1 recurring payment' : `${usage.recurring} recurring payments`] : []),
  ].join(' and ');
  const footnote = [
    category.archived
      ? 'Bringing it back returns it to quick add and its ledgers.'
      : 'Archiving hides it from quick add and the home tiles; its history stays.',
    unused
      ? 'It has never been used, so it can also be deleted for good.'
      : `It has ${uses}, so it can't be deleted.`,
  ].join(' ');
  const shownName = name ?? category.name;
  const problemAt = (where: NonNullable<typeof problem>['where']) =>
    problem?.where === where && (
      <p className={styles.problem} role="alert">
        {problem.text}
      </p>
    );

  const change = async (changes: Partial<CategoryFields>) => {
    try {
      await updateCategory(db, categoryId, changes, new Date());
      setProblem(null);
      return true;
    } catch (error) {
      setProblem({ where: 'name', text: describe(error, 'category') });
      return false;
    }
  };

  const saveName = async () => {
    if (name === null || name === category.name) return;
    if (await change({ name })) setName(null);
  };

  const renameSub = async (sub: Subcategory, input: HTMLInputElement) => {
    if (input.value === sub.name) return;
    try {
      await renameSubcategory(db, sub.id, input.value, new Date());
      setProblem(null);
    } catch (error) {
      input.value = sub.name;
      setProblem({ where: 'subs', text: describe(error, 'subcategory') });
    }
  };

  const removeSub = async (sub: Subcategory) => {
    // Payments still using it carry on without it: say which, and let it be called off.
    const using = await paymentsUsingSubcategory(db, sub.id, today);
    if (
      using.length > 0 &&
      !window.confirm(
        `Remove ${sub.name}?\n\n${names(using)} ${using.length === 1 ? 'uses' : 'use'} it. Their next payments will have no subcategory. Past expenses keep it.`,
      )
    ) {
      return;
    }
    const { paymentIds } = await removeSubcategory(db, sub.id, today, new Date());
    onUndoable(`${sub.name} removed`, () => restoreSubcategory(db, sub.id, new Date(), paymentIds));
  };

  const addSub = async () => {
    if (newSub.trim() === '') return;
    try {
      await addSubcategory(db, categoryId, newSub, new Date());
      setNewSub('');
      setProblem(null);
    } catch (error) {
      setProblem({ where: 'subs', text: describe(error, 'subcategory') });
    }
  };

  const remove = async () => {
    try {
      const stamp = await deleteCategory(db, categoryId, new Date());
      onDeleted(categoryId, category.name, stamp);
    } catch (error) {
      setProblem({ where: 'archive', text: describe(error, 'category') });
    }
  };

  const archive = async () => {
    // Paused payments count too: archiving ends them as well.
    const running = payments.map((p) => p.name);
    if (
      running.length > 0 &&
      !window.confirm(
        `Archive ${category.name}?\n\n${names(running)} still ${running.length === 1 ? 'adds payments' : 'add payments'} here. Archiving ends ${running.length === 1 ? 'it' : 'them'}; past expenses stay. To keep ${running.length === 1 ? 'it' : 'them'}, move ${running.length === 1 ? 'it' : 'each'} to another category first.`,
      )
    ) {
      return;
    }
    try {
      const snapshot = await archiveCategory(db, categoryId, today, new Date());
      onArchived(categoryId, category.name, snapshot);
    } catch (error) {
      setProblem({ where: 'archive', text: describe(error, 'category') });
    }
  };

  return (
    <main key={categoryId} className={styles.screen} style={categoryStyle(category.colour)}>
      <div className={styles.topBar}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Categories
        </HapticButton>
      </div>

      {category.archived && (
        <p className={styles.archivedBanner}>
          Archived: hidden from quick add and the home tiles. Its past spending stays in Reports and Transactions.
        </p>
      )}

      <section className={`${styles.card} ${styles.padded}`} aria-label="Name, icon and colour">
        <div className={styles.nameRow}>
          <span className={styles.bigIcon}>
            <Icon name={category.icon} size={28} />
          </span>
          <label className={styles.field}>
            Name
            <input
              className={styles.input}
              value={shownName}
              maxLength={60}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={blurOnEnter}
            />
          </label>
        </div>
        {problemAt('name')}
        <p className={styles.label}>Icon</p>
        <IconPicker
          label="Icon"
          value={category.icon}
          colour={category.colour}
          onChange={(icon) => void change({ icon })}
        />
        <p className={styles.label}>Colour</p>
        <ColourPicker label="Colour" colours={CATEGORY_COLOURS} value={category.colour} onChange={(colour) => void change({ colour })} />
      </section>

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Subcategories</h2>
        <span className={styles.sectionNote}>Optional · drag to reorder</span>
      </div>
      <div className={styles.card}>
        <ReorderList
          items={subcategories}
          getKey={(s) => s.id}
          handleLabel={(s) => `Move ${s.name}`}
          onReorder={(ids) => void reorderSubcategories(db, ids, new Date())}
          renderItem={(sub) => (
            <div className={styles.sub}>
              <HapticButton
                className={styles.remove}
                aria-label={`Remove ${sub.name}`}
                onClick={() => void removeSub(sub)}
              >
                <span className={styles.removeDot}>
                  <Icon name="minus" size={14} strokeWidth={3.5} />
                </span>
              </HapticButton>
              <input
                key={`${sub.id}/${sub.name}`}
                className={styles.subInput}
                aria-label={`Name of ${sub.name}`}
                defaultValue={sub.name}
                maxLength={60}
                autoComplete="off"
                enterKeyHint="done"
                onBlur={(event) => void renameSub(sub, event.currentTarget)}
                onKeyDown={blurOnEnter}
              />
            </div>
          )}
        />
        <div className={styles.addRow}>
          <span className={styles.remove} aria-hidden="true">
            <span className={`${styles.removeDot} ${styles.addDot}`}>
              <Icon name="plus" size={14} strokeWidth={3.5} />
            </span>
          </span>
          <input
            className={styles.subInput}
            aria-label="New subcategory"
            placeholder="Add subcategory"
            value={newSub}
            maxLength={60}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setNewSub(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void addSub();
            }}
          />
          {newSub.trim() !== '' && (
            <HapticButton className={styles.addButton} onClick={() => void addSub()}>
              Add
            </HapticButton>
          )}
        </div>
      </div>
      {problemAt('subs')}
      <p className={styles.hint}>
        Renaming a subcategory renames it on past expenses too. Removing one keeps its expenses; they show as No
        subcategory.
      </p>

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Bills and subscriptions</h2>
        {totalsText && <span className={styles.sectionNote}>{totalsText}</span>}
      </div>
      <div className={styles.card}>
        {payments.map(({ recurring, subcategory, ledger, name }) => (
          <HapticButton
            key={recurring.id}
            wrapClassName={styles.rowWrap}
            className={`${styles.payment} ${recurring.paused ? styles.paused : ''}`}
            onClick={() => onOpenPayment(recurring.id)}
          >
            <span className={styles.paymentIcon}>
              <Icon name={recurring.kind === 'bill' ? 'receipt' : 'repeat'} size={18} />
            </span>
            <span className={styles.rowText}>
              <span className={styles.rowName}>{name}</span>
              <span className={styles.rowDetail}>
                {[
                  KIND_LABELS[recurring.kind],
                  ...(ledgers.length > 1 ? [ledger.name] : []),
                  ...(subcategory ? [subcategory.name] : []),
                  recurring.paused ? 'Paused' : `${describeDay(recurring.every, recurring.startDate)}`,
                ].join(' · ')}
              </span>
            </span>
            <span className={styles.paymentAmount}>
              {formatPence(recurring.amount)}
              <span className={styles.visuallyHidden}> {everyAdverb(recurring.every)}</span>
            </span>
            <span className={styles.chevron}>
              <Icon name="chevron-right" size={16} strokeWidth={2.5} />
            </span>
          </HapticButton>
        ))}
        {!category.archived && ledgers.length > 0 && (
          <HapticButton wrapClassName={styles.rowWrap} className={styles.addPayment} onClick={() => onAddPayment(categoryId)}>
            <span className={`${styles.removeDot} ${styles.addDot}`}>
              <Icon name="plus" size={14} strokeWidth={3.5} />
            </span>
            Add bill or subscription
          </HapticButton>
        )}
      </div>
      <p className={styles.hint}>
        {ledgers.length === 0 && !category.archived
          ? 'Add it to a ledger first, in Settings › Ledgers, to give it bills or subscriptions.'
          : 'Each is added automatically on its day. All of them are also in Settings › Recurring payments.'}
      </p>

      <h2 className={styles.sectionTitle}>Used in</h2>
      <div className={styles.chips}>
        {ledgers.map((ledger) => (
          <span key={ledger.id} className={styles.chip} style={categoryStyle(ledger.colour)}>
            <span className={styles.chipDot} />
            <span className={styles.chipLabel}>{ledger.name}</span>
          </span>
        ))}
      </div>
      <p className={styles.hint}>
        {ledgers.length === 0
          ? 'Not in any ledger yet. Add it from Settings › Ledgers.'
          : 'Manage which ledgers use this category in Settings › Ledgers.'}
      </p>

      <div className={styles.card}>
        {category.archived && (
          <HapticButton
            wrapClassName={styles.rowWrap}
            className={`${styles.dangerRow} ${styles.restoreRow}`}
            onClick={() => void restoreCategory(db, categoryId, new Date())}
          >
            <Icon name="archive" size={20} />
            Bring back {category.name}
          </HapticButton>
        )}
        {!category.archived && (
          <HapticButton wrapClassName={styles.rowWrap} className={styles.dangerRow} onClick={() => void archive()}>
            <Icon name="archive" size={20} />
            Archive {category.name}
          </HapticButton>
        )}
        {/* Delete is always there, greyed out once the category has spending. */}
        <HapticButton
          wrapClassName={styles.rowWrap}
          className={styles.dangerRow}
          disabled={!unused}
          aria-description={unused ? undefined : `It has ${uses}, so it can't be deleted`}
          onClick={() => void remove()}
        >
          <Icon name="trash" size={20} />
          Delete {category.name}
        </HapticButton>
      </div>
      {problemAt('archive')}
      <p className={styles.hint}>{footnote}</p>
    </main>
  );
}
