import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type KeyboardEvent } from 'react';
import {
  addCategoryToLedger,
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
  type CategoryFields,
} from '../../data/categories.ts';
import type { BudgetSnapshot } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { LedgerChangeError, removeCategoryFromLedger, restoreCategoryToLedger } from '../../data/ledgerSettings.ts';
import { describeNameProblem } from '../../domain/category.ts';
import type { IsoDate } from '../../domain/dates.ts';
import { CATEGORY_COLOURS, type Id, type Ledger, type Subcategory } from '../../domain/model.ts';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { MenuChip } from '../../ui/MenuChip.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { ReorderList } from '../../ui/ReorderList.tsx';
import styles from './Categories.module.css';

export interface CategoryEditScreenProps {
  categoryId: Id;
  today: IsoDate;
  onBack: () => void;
  /** Shows a message with Undo, after removing a subcategory or ledger membership. */
  onUndoable: (message: string, undo: () => Promise<void>) => void;
  /** After archiving, so the app can go back to the list with Undo; `snapshots` are the budgets it replaced. */
  onArchived: (categoryId: Id, name: string, snapshots: BudgetSnapshot[]) => void;
  /** After deleting one never used; `stamp` undoes it. */
  onDeleted: (categoryId: Id, name: string, stamp: string) => void;
}

/** Why a change was refused, in words. */
function describe(error: unknown, what: 'category' | 'subcategory'): string {
  if (!(error instanceof CategoryChangeError)) return "Couldn't save. Please try again.";
  if (error.problem === 'recurring-running') {
    const payments = error.count === 1 ? '1 recurring payment' : `${error.count} recurring payments`;
    return `It still has ${payments}. End or delete ${error.count === 1 ? 'it' : 'them'} first, in Settings › Recurring payments.`;
  }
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
}: CategoryEditScreenProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getCategoryEditView(db, categoryId, today), [db, categoryId, today]);
  const [name, setName] = useState<string | null>(null);
  const [newSub, setNewSub] = useState('');
  const [problem, setProblem] = useState<{ where: 'name' | 'subs' | 'ledgers' | 'archive'; text: string } | null>(null);
  const [removingLedger, setRemovingLedger] = useState<Id | null>(null);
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

  const { category, subcategories, ledgers, otherLedgers, usage } = view;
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
    await removeSubcategory(db, sub.id, new Date());
    onUndoable(`${sub.name} removed`, () => restoreSubcategory(db, sub.id, new Date()));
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

  const takeOut = async (ledger: Ledger) => {
    const placementId = view.ledgerCategoryIds.get(ledger.id);
    if (!placementId || removingLedger !== null) return;
    setRemovingLedger(ledger.id);
    setProblem(null);
    try {
      const { snapshots } = await removeCategoryFromLedger(db, placementId, today, new Date());
      onUndoable(`${category.name} taken out of ${ledger.name}`, () =>
        restoreCategoryToLedger(db, placementId, snapshots, new Date()),
      );
    } catch (error) {
      const text = error instanceof LedgerChangeError && error.problem === 'recurring-running'
        ? `${ledger.name} still has ${error.count === 1 ? 'a recurring payment' : `${error.count} recurring payments`} in this category. End or move ${error.count === 1 ? 'it' : 'them'} first.`
        : "Couldn't remove it from this ledger. Please try again.";
      setProblem({ where: 'ledgers', text });
    } finally {
      setRemovingLedger(null);
    }
  };

  const addToLedger = async (ledgerId: Id) => {
    try {
      await addCategoryToLedger(db, categoryId, ledgerId, new Date());
      setProblem(null);
    } catch (error) {
      setProblem({ where: 'ledgers', text: describe(error, 'category') });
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
    try {
      const snapshots = await archiveCategory(db, categoryId, today, new Date());
      onArchived(categoryId, category.name, snapshots);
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
        {category.recurring &&
          `Each ${category.recurring} is a subcategory here. New ones can also be added as you go: tap New when adding a payment. `}
        Renaming a subcategory renames it on past expenses too. Removing one keeps its expenses; they show as No
        subcategory.
      </p>

      <h2 className={styles.sectionTitle}>Used in</h2>
      <div className={styles.chips}>
        {ledgers.map((ledger) => (
          <span key={ledger.id} className={styles.chip} style={categoryStyle(ledger.colour)}>
            <span className={styles.chipDot} />
            <span className={styles.chipLabel}>{ledger.name}</span>
            <HapticButton
              wrapClassName={styles.chipRemoveWrap}
              className={styles.chipRemove}
              aria-label={`Remove ${category.name} from ${ledger.name}`}
              disabled={removingLedger !== null}
              onClick={() => void takeOut(ledger)}
            >
              <span className={styles.removeDot}><Icon name="minus" size={14} strokeWidth={3.5} /></span>
            </HapticButton>
          </span>
        ))}
        {otherLedgers.length > 0 && !category.archived && removingLedger === null && (
          <MenuChip
            label="Add to a ledger"
            value=""
            shown={ledgers.length === 0 ? 'Add to a ledger' : 'Add to another'}
            options={[{ value: '', label: 'Choose a ledger' }, ...otherLedgers.map((l) => ({ value: l.id, label: l.name }))]}
            onChange={(ledgerId) => {
              if (ledgerId) void addToLedger(ledgerId);
            }}
          />
        )}
      </div>
      {problemAt('ledgers')}
      <p className={styles.hint}>
        {ledgers.length === 0
          ? 'In no ledger yet, so it isn’t in quick add. Add it to one to use it.'
          : `Each ledger keeps its own ${category.name} spending. Tap − to remove it from a ledger; its past spending stays in Reports and Transactions.`}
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
