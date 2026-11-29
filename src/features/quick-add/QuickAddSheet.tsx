import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { addExpense, deleteExpense, updateExpense } from '../../data/expenses.ts';
import { getLedgerView, listLedgers, listLedgersWithRepeating } from '../../data/ledgers.ts';
import { addSubcategory } from '../../data/categories.ts';
import { addRecurring, updateRecurring } from '../../data/recurring.ts';
import { addDays, formatDay, isIsoDate, type IsoDate } from '../../domain/dates.ts';
import { cleanNote, MAX_NOTE_LENGTH } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import {
  displayTypedAmount,
  formatPence,
  parseAmount,
  pressKey,
  typedFromPence,
  type KeypadKey,
  type Pence,
} from '../../domain/money.ts';
import { describeSchedule, repeatRule, type Recurring, type RecurringEvery } from '../../domain/recurring.ts';
import { AutoHeight } from '../../ui/AutoHeight.tsx';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Keypad } from '../../ui/Keypad.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './QuickAddSheet.module.css';

export const QUICK_ADD_TITLE_ID = 'quick-add-title';

/** What quick add just saved, so it can be undone. */
export interface SavedEntry {
  kind: 'expense' | 'recurring';
  id: Id;
  amount: Pence;
  categoryName: string;
}

export interface QuickAddSheetProps {
  ledgerId: Id;
  today: IsoDate;
  onClose: () => void;
  /** Called after adding, before the sheet closes. */
  onSaved?: (saved: SavedEntry) => void;
  /** An expense to edit instead of adding a new one; `ledgerId` is its ledger. */
  editing?: Expense;
  /** Called after the expense being edited is deleted, before the sheet closes. */
  onDeleted?: (expense: Expense) => void;
  /** A recurring payment to edit from its next payment (`nextDate`) onwards; `ledgerId` is its ledger. */
  editingRecurring?: { recurring: Recurring; nextDate: IsoDate };
  /**
   * Adding a recurring payment (from Recurring payments): only bill and
   * subscription categories are offered, and the payment always repeats.
   */
  recurringOnly?: boolean;
}

const EVERY_OPTIONS: readonly { value: RecurringEvery; label: string }[] = [
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formatShortDate = (date: IsoDate) => shortDate.format(new Date(`${date}T00:00:00Z`));

const TYPED_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.']);

/**
 * The quick add sheet: amount, category, optional subcategory, date, note, and
 * Repeat, which turns the expense into a monthly or yearly recurring payment.
 * Given an expense in `editing`, the same sheet edits or deletes it instead.
 */
export function QuickAddSheet({
  ledgerId: initialLedgerId,
  today,
  onClose,
  onSaved,
  editing,
  onDeleted,
  editingRecurring,
  recurringOnly = false,
}: QuickAddSheetProps) {
  const rec = editingRecurring?.recurring;
  // A recurring payment, new or edited, can only be in a bill or subscription category.
  const onlyRepeating = rec !== undefined || recurringOnly;
  const db = getDatabase();
  const [chosenLedgerId, setLedgerId] = useState<Id>(initialLedgerId);
  const ledgers = useLiveQuery(
    async () => (onlyRepeating ? listLedgersWithRepeating(db) : listLedgers(db)),
    [db, onlyRepeating],
  );
  // Adding a recurring payment in a ledger with no bills or subscriptions starts in one that has them.
  const ledgerId =
    recurringOnly && ledgers && ledgers.length > 0 && !ledgers.some((l) => l.id === chosenLedgerId)
      ? ledgers[0]!.id
      : chosenLedgerId;
  const view = useLiveQuery(() => getLedgerView(db, ledgerId), [db, ledgerId]);

  const existing = editing ?? rec;
  const [amountText, setAmountText] = useState(existing ? typedFromPence(existing.amount) : '');
  const [ledgerCategoryId, setLedgerCategoryId] = useState<Id | null>(existing?.ledgerCategoryId ?? null);
  const [subcategoryId, setSubcategoryId] = useState<Id | null>(existing?.subcategoryId ?? null);
  const [date, setDate] = useState<IsoDate>(editing?.date ?? editingRecurring?.nextDate ?? today);
  const [note, setNote] = useState(existing?.note ?? '');
  const [repeatChosen, setRepeatChosen] = useState(false);
  // Repeats yearly by default in a yearly ledger (an annual subscription in Life), monthly otherwise.
  const [everyChosen, setEvery] = useState<RecurringEvery | null>(rec?.every ?? null);
  const every: RecurringEvery = everyChosen ?? (view?.ledger.period === 'year' ? 'year' : 'month');
  const [endDate, setEndDate] = useState<IsoDate | null>(rec?.endDate ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseAmount(amountText) ?? 0;
  const selected = view?.categories.find((c) => c.ledgerCategory.id === ledgerCategoryId);
  // Subscriptions always repeat, bills repeat if chosen, other categories never
  // do. Editing changes one expense, so there's no Repeat; editing a recurring
  // payment always repeats.
  const rule = onlyRepeating ? 'always' : selected && !editing ? repeatRule(selected.category) : 'never';
  const repeating = rule === 'always' || (rule === 'optional' && repeatChosen);
  const endsBeforeStart = repeating && endDate !== null && endDate < date;
  const canSave = amount > 0 && selected !== undefined && !saving && !endsBeforeStart;

  // The category grid swaps to the chosen category's subcategories in the same
  // space, like picking a category and then a subcategory. "Back" shows the grid.
  const [picking, setPicking] = useState(!existing);
  const hasSubcategories = selected !== undefined && selected.subcategories.length > 0;
  // Each bill or subscription is a subcategory (Rent, Netflix), so a new one can be named right here.
  const canAddSubcategory = selected !== undefined && selected.category.recurring !== null && !editing;
  const showGrid = picking || !(hasSubcategories || canAddSubcategory);
  // The name typed into the New chip, or null while it shows as a button.
  const [newSubName, setNewSubName] = useState<string | null>(null);

  const addNewSubcategory = async () => {
    const name = newSubName ?? '';
    setNewSubName(null);
    if (!selected || name.trim() === '') return;
    // One with that name already: just choose it.
    const same = selected.subcategories.find(
      (s) => s.name.toLocaleLowerCase('en-GB') === name.trim().toLocaleLowerCase('en-GB'),
    );
    if (same) {
      setSubcategoryId(same.id);
      return;
    }
    try {
      const created = await addSubcategory(db, selected.category.id, name, new Date());
      setSubcategoryId(created.id);
      setError(null);
    } catch {
      setError(`Couldn't add "${name.trim()}". Try a shorter name.`);
    }
  };

  const chooseCategory = (id: Id, alreadyChosen: boolean) => {
    setLedgerCategoryId(id);
    setPicking(false);
    if (!alreadyChosen) {
      setSubcategoryId(null);
      setRepeatChosen(false);
    }
  };

  // Each ledger has its own categories, so switching ledger starts the choice again.
  const chooseLedger = (id: Id) => {
    if (id === ledgerId) return;
    setLedgerId(id);
    setLedgerCategoryId(null);
    setSubcategoryId(null);
    setRepeatChosen(false);
    setEvery(null);
    setPicking(true);
  };

  const press = (key: KeypadKey) => setAmountText((text) => pressKey(text, key));

  // Lets a hardware keyboard type the amount, for testing on a computer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (TYPED_KEYS.has(event.key)) press(event.key as KeypadKey);
      else if (event.key === 'Backspace') press('delete');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const save = async () => {
    if (!canSave || !selected) return;
    setSaving(true);
    setError(null);
    try {
      const base = { ledgerCategoryId: selected.ledgerCategory.id, subcategoryId, amount, note: cleanNote(note) };
      const categoryName = selected.category.name;
      if (editing) {
        await updateExpense(db, editing.id, { ...base, date }, new Date());
      } else if (rec) {
        await updateRecurring(db, rec.id, { ...base, every, startDate: date, endDate }, today, new Date());
      } else if (repeating) {
        const saved = await addRecurring(db, { ...base, every, startDate: date, endDate }, today, new Date());
        onSaved?.({ kind: 'recurring', id: saved.id, amount, categoryName });
      } else {
        const saved = await addExpense(db, { ...base, date }, new Date());
        onSaved?.({ kind: 'expense', id: saved.id, amount, categoryName });
      }
      onClose();
    } catch {
      setError(rec && date <= today ? 'Choose a next payment after today.' : "Couldn't save. Please try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing || saving) return;
    setSaving(true);
    setError(null);
    try {
      await deleteExpense(db, editing.id, new Date());
      onDeleted?.(editing);
      onClose();
    } catch {
      setError("Couldn't delete. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className={styles.quickAdd}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <button type="button" className={styles.cancel} onClick={onClose}>
          Cancel
        </button>
        <h1 id={QUICK_ADD_TITLE_ID} className={styles.title}>
          {rec ? 'Edit payment' : editing ? 'Edit expense' : recurringOnly ? 'Add payment' : 'Add expense'}
        </h1>
        {view && (
          <label className={styles.ledger}>
            <span className={styles.ledgerPill} aria-hidden="true">
              {view.ledger.name}
              <Icon name="chevron-down" size={14} strokeWidth={2.5} />
            </span>
            <select
              aria-label="Ledger"
              className={styles.ledgerSelect}
              value={ledgerId}
              onChange={(event) => {
                // Let go of focus once a ledger is chosen, so the pill doesn't stay highlighted.
                event.target.blur();
                chooseLedger(event.target.value);
              }}
            >
              {ledgers?.map((ledger) => (
                <option key={ledger.id} value={ledger.id}>
                  {ledger.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      <p className={styles.amount} aria-live="polite" aria-label={`Amount: ${displayTypedAmount(amountText)}`}>
        <span className={amountText === '' ? styles.amountEmpty : undefined}>{displayTypedAmount(amountText)}</span>
        <span className={styles.caret} aria-hidden="true" />
      </p>
      {rec && (
        <p className={styles.editNote}>
          <Icon name="repeat" size={14} />
          Changes start from the next payment
        </p>
      )}
      {editing?.recurringId && (
        <p className={styles.editNote}>
          <Icon name="repeat" size={14} />
          Changes this payment only
        </p>
      )}

      <AutoHeight>
        {showGrid ? (
          <div role="group" aria-label="Category" className={styles.grid} key="grid">
            {view?.categories
              .filter(({ category }) => !onlyRepeating || category.recurring !== null)
              .map(({ ledgerCategory, category }) => {
              const on = ledgerCategory.id === ledgerCategoryId;
              return (
                <HapticButton
                  key={ledgerCategory.id}
                  aria-pressed={on}
                  className={`${styles.tile} ${on ? styles.on : ''}`}
                  style={categoryStyle(category.colour)}
                  onClick={() => chooseCategory(ledgerCategory.id, on)}
                >
                  <CategoryIcon icon={category.icon} colour={category.colour} />
                  <span className={styles.tileName}>{category.name}</span>
                </HapticButton>
              );
            })}
          </div>
        ) : (
          selected && (
            <div className={styles.subView} key={selected.ledgerCategory.id}>
              <p id="qa-subcategory" className={styles.label}>
                Subcategory <span className={styles.optional}>(optional)</span>
              </p>
              <div
                role="group"
                aria-labelledby="qa-subcategory"
                className={styles.subcategories}
                style={categoryStyle(selected.category.colour)}
              >
              <HapticButton
                aria-label={`Change category (now ${selected.category.name})`}
                className={styles.backChip}
                onClick={() => setPicking(true)}
              >
                <Icon name="chevron-left" size={16} strokeWidth={2.5} />
                <CategoryIcon icon={selected.category.icon} colour={selected.category.colour} size="tiny" />
                {selected.category.name}
              </HapticButton>
              {selected.subcategories.map((sub) => {
                const on = sub.id === subcategoryId;
                return (
                  <HapticButton
                    key={sub.id}
                    aria-pressed={on}
                    className={`${styles.subChip} ${on ? styles.on : ''}`}
                    onClick={() => setSubcategoryId(on ? null : sub.id)}
                  >
                    {sub.name}
                  </HapticButton>
                );
              })}
              {canAddSubcategory &&
                (newSubName === null ? (
                  <HapticButton
                    className={`${styles.subChip} ${styles.newChip}`}
                    aria-label={`New ${selected.category.recurring === 'subscription' ? 'subscription' : 'bill'}`}
                    onClick={() => setNewSubName('')}
                  >
                    <Icon name="plus" size={14} strokeWidth={3} />
                    New
                  </HapticButton>
                ) : (
                  <input
                    // Opened by a tap on New, so the keyboard comes up for the name.
                    autoFocus
                    className={`${styles.subChip} ${styles.newInput}`}
                    aria-label={`Name of the new ${selected.category.recurring === 'subscription' ? 'subscription' : 'bill'}`}
                    placeholder={selected.category.recurring === 'subscription' ? 'e.g. Netflix' : 'e.g. Rent'}
                    value={newSubName}
                    maxLength={40}
                    autoComplete="off"
                    enterKeyHint="done"
                    onChange={(event) => setNewSubName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                      if (event.key === 'Escape') setNewSubName(null);
                    }}
                    onBlur={() => void addNewSubcategory()}
                  />
                ))}
              </div>
            </div>
          )
        )}
      </AutoHeight>

      <div className={styles.row}>
        <label className={styles.dateButton}>
          <Icon name="calendar" size={18} />
          <span>{formatDay(date, today)}</span>
          <span className={styles.visuallyHidden}>Date</span>
          <input
            type="date"
            className={styles.dateInput}
            value={date}
            required
            // A recurring payment's next payment can't be in the past: past payments are already added.
            {...(rec ? { min: addDays(today, 1) } : {})}
            onChange={(event) => {
              if (isIsoDate(event.target.value)) setDate(event.target.value);
            }}
          />
        </label>
        {rule === 'optional' && (
          <HapticButton
            className={`${styles.repeatButton} ${repeating ? styles.repeatOn : ''}`}
            aria-pressed={repeating}
            onClick={() => setRepeatChosen(!repeatChosen)}
          >
            <Icon name="repeat" size={18} />
            Repeat
          </HapticButton>
        )}
        <label className={styles.note}>
          <Icon name="pencil" size={16} />
          <span className={styles.visuallyHidden}>Note</span>
          <input
            type="text"
            placeholder="Note"
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            enterKeyHint="done"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>

      <div className={`${styles.reveal} ${repeating ? styles.open : ''}`} inert={!repeating}>
        <div className={styles.revealInner}>
          <div className={styles.repeatPanel}>
            <div className={styles.repeatControls}>
              <div role="group" aria-label="How often" className={styles.segmented}>
                {EVERY_OPTIONS.map((option) => (
                  <HapticButton
                    key={option.value}
                    aria-pressed={every === option.value}
                    className={`${styles.segment} ${every === option.value ? styles.segmentOn : ''}`}
                    onClick={() => setEvery(option.value)}
                  >
                    {option.label}
                  </HapticButton>
                ))}
              </div>
              <label className={styles.endsButton}>
                <span className={styles.endsLabel}>Ends</span>
                <strong>{endDate === null ? 'Never' : formatShortDate(endDate)}</strong>
                <Icon name="chevron-down" size={14} strokeWidth={2.5} />
                <span className={styles.visuallyHidden}>End date</span>
                <input
                  type="date"
                  className={styles.dateInput}
                  value={endDate ?? ''}
                  min={date}
                  onChange={(event) => setEndDate(isIsoDate(event.target.value) ? event.target.value : null)}
                />
              </label>
            </div>
            {endsBeforeStart && (
              <p className={styles.repeatWarning} role="alert">
                The end date is before the first payment.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className={styles.bottom}>
        <Keypad onPress={press} className={styles.keys} />

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          {editing && (
            <HapticButton
              wrapClassName={styles.deleteWrap}
              className={styles.delete}
              aria-label="Delete expense"
              disabled={saving}
              onClick={() => void remove()}
            >
              <Icon name="trash" size={22} />
            </HapticButton>
          )}
          <HapticButton
            wrapClassName={styles.saveWrap}
            className={styles.save}
            disabled={!canSave}
            onClick={() => void save()}
          >
            {existing ? 'Save' : 'Add'}
            {amount > 0 && ` ${formatPence(amount)}`}
            {repeating && amount > 0 && ` ${describeSchedule(every, date)}`}
          </HapticButton>
        </div>
      </div>
    </div>
  );
}
