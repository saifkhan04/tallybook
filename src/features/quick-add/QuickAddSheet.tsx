import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getDatabase } from '../../data/db.ts';
import { addExpense, deleteExpense, updateExpense } from '../../data/expenses.ts';
import { getLedgerView, listLedgers } from '../../data/ledgers.ts';
import { addRecurring, updateRecurring } from '../../data/recurring.ts';
import { addDays, formatDay, isIsoDate, type IsoDate } from '../../domain/dates.ts';
import { cleanNote, MAX_NOTE_LENGTH } from '../../domain/expense.ts';
import type { Expense, Id, RecurringKind } from '../../domain/model.ts';
import {
  displayTypedAmount,
  formatPence,
  parseAmount,
  pressKey,
  typedFromPence,
  type KeypadKey,
  type Pence,
} from '../../domain/money.ts';
import {
  describeEvery,
  everyAdverb,
  KIND_LABELS,
  MAX_RECURRING_NAME_LENGTH,
  RECURRING_EVERY,
  type Recurring,
  type RecurringEvery,
} from '../../domain/recurring.ts';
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
  /** The expense's category, or the payment's own name. */
  name: string;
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
  /** Opens the recurring payment that added the expense being edited. */
  onEditPayment?: (recurringId: Id) => void;
  /**
   * A recurring payment to edit from its next payment (`nextDate`) onwards;
   * `ledgerId` is its ledger and `pastPayments` how many expenses it has added.
   */
  editingRecurring?: { recurring: Recurring; nextDate: IsoDate; pastPayments: number };
  /**
   * Adding a bill or subscription, from Recurring payments or a category's
   * page; with `ledgerCategoryId` that category (in `ledgerId`) is chosen already.
   */
  newPayment?: { ledgerCategoryId: Id | null };
}

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formatShortDate = (date: IsoDate) => shortDate.format(new Date(`${date}T00:00:00Z`));

const TYPED_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.']);
const KINDS: readonly RecurringKind[] = ['bill', 'subscription'];

/**
 * The quick add sheet: amount, category, optional subcategory, date and note.
 * Given an expense in `editing`, the same sheet edits or deletes it instead.
 *
 * It's also where bills and subscriptions are set up and edited, in the same
 * sheet: name first, amount, Bill or Subscription, ledger, category and how often it
 * repeats, from its first (or next) payment.
 */
export function QuickAddSheet({
  ledgerId: initialLedgerId,
  today,
  onClose,
  onSaved,
  editing,
  onDeleted,
  onEditPayment,
  editingRecurring,
  newPayment,
}: QuickAddSheetProps) {
  const rec = editingRecurring?.recurring;
  const forPayment = rec !== undefined || newPayment !== undefined;
  const db = getDatabase();
  const [ledgerId, setLedgerId] = useState<Id>(initialLedgerId);
  const data = useLiveQuery(async () => {
    const [ledgers, view, source] = await Promise.all([
      listLedgers(db),
      getLedgerView(db, ledgerId),
      editing?.recurringId ? db.recurring.get(editing.recurringId) : undefined,
    ]);
    return { ledgers, view, source };
  }, [db, ledgerId, editing?.recurringId]);
  const { ledgers, view, source } = data ?? {};

  const existing = editing ?? rec;
  const [amountText, setAmountText] = useState(existing ? typedFromPence(existing.amount) : '');
  const [ledgerCategoryId, setLedgerCategoryId] = useState<Id | null>(
    existing?.ledgerCategoryId ?? newPayment?.ledgerCategoryId ?? null,
  );
  const [subcategoryId, setSubcategoryId] = useState<Id | null>(editing?.subcategoryId ?? null);
  const [date, setDate] = useState<IsoDate>(editing?.date ?? editingRecurring?.nextDate ?? today);
  const [note, setNote] = useState(editing?.note ?? '');
  const [name, setName] = useState(rec?.name ?? '');
  const [field, setField] = useState<'amount' | 'name' | 'note'>('amount');
  const [kind, setKind] = useState<RecurringKind>(rec?.kind ?? 'subscription');
  // Repeats yearly by default in a yearly ledger (an annual subscription in Life), monthly otherwise.
  const [everyChosen, setEvery] = useState<RecurringEvery | null>(rec?.every ?? null);
  const every: RecurringEvery = everyChosen ?? (view?.ledger.period === 'year' ? 'year' : 'month');
  const [endDate, setEndDate] = useState<IsoDate | null>(rec?.endDate ?? null);
  const [movePast, setMovePast] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseAmount(amountText) ?? 0;
  const selected = view?.categories.find((c) => c.ledgerCategory.id === ledgerCategoryId);
  const endsBeforeStart = forPayment && endDate !== null && endDate < date;
  const canSave =
    amount > 0 && selected !== undefined && !saving && !endsBeforeStart && (!forPayment || name.trim() !== '');
  // A payment that isn't monthly lands whole in one month of a monthly ledger: worth a word.
  const lumpyInMonthly = forPayment && every !== 'month' && view?.ledger.period === 'month';
  // Moving an existing payment to another category can take the expenses it added along.
  const canMovePast =
    rec !== undefined && (editingRecurring?.pastPayments ?? 0) > 0 && selected !== undefined &&
    selected.ledgerCategory.id !== rec.ledgerCategoryId;

  // The category grid swaps to the chosen category's subcategories in the same
  // space, like picking a category and then a subcategory. "Back" shows the grid.
  const [picking, setPicking] = useState(!existing && !newPayment?.ledgerCategoryId);
  const hasSubcategories = selected !== undefined && selected.subcategories.length > 0;
  const showGrid = forPayment || picking || !hasSubcategories;

  const chooseCategory = (id: Id, alreadyChosen: boolean) => {
    setLedgerCategoryId(id);
    setPicking(false);
    if (!alreadyChosen) setSubcategoryId(null);
  };

  // Each ledger has its own categories, so switching ledger starts the choice again.
  const chooseLedger = (id: Id) => {
    if (id === ledgerId) return;
    setLedgerId(id);
    setLedgerCategoryId(null);
    setSubcategoryId(null);
    setEvery(null);
    setPicking(true);
  };

  const focusAmount = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setField('amount');
  }, []);
  const textKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      focusAmount();
    }
  };
  const press = useCallback((key: KeypadKey) => {
    focusAmount();
    setAmountText((text) => pressKey(text, key));
  }, [focusAmount]);

  // Hardware keyboards follow the same active field as the on-screen keyboard.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (field !== 'amount') return;
      if (TYPED_KEYS.has(event.key)) {
        event.preventDefault();
        press(event.key as KeypadKey);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        press('delete');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [field, press]);

  const save = async () => {
    if (!canSave || !selected) return;
    setSaving(true);
    setError(null);
    try {
      const base = { ledgerCategoryId: selected.ledgerCategory.id, amount };
      const payment = { ...base, name, kind, every, startDate: date, endDate };
      if (editing) {
        await updateExpense(db, editing.id, { ...base, subcategoryId, note: cleanNote(note), date }, new Date());
      } else if (rec) {
        await updateRecurring(db, rec.id, payment, today, new Date(), { movePast: canMovePast && movePast });
      } else if (forPayment) {
        const saved = await addRecurring(db, payment, today, new Date());
        onSaved?.({ kind: 'recurring', id: saved.id, amount, name: saved.name });
      } else {
        const saved = await addExpense(db, { ...base, subcategoryId, note: cleanNote(note), date }, new Date());
        onSaved?.({ kind: 'expense', id: saved.id, amount, name: selected.category.name });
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

  const saveLabel = (() => {
    const money = amount > 0 ? ` ${formatPence(amount)}` : '';
    if (existing) return `Save${money}`;
    if (!forPayment) return `Add${money}`;
    const what = name.trim() === '' ? '' : ` ${name.trim()} ·`;
    return amount > 0 ? `Add${what}${money} ${everyAdverb(every)}` : 'Add';
  })();

  const ledgerPicker = view && (
    <label className={styles.ledgerRow}>
      <span className={styles.ledgerPill} aria-hidden="true">
        <Icon name="wallet" size={20} />
        <span className={styles.ledgerLabel}>Ledger</span>
        <strong>{view.ledger.name}</strong>
        <span className={styles.ledgerLabel}>· {view.ledger.period === 'month' ? 'monthly' : 'yearly'}</span>
        <Icon name="chevron-down" size={14} strokeWidth={2.5} />
      </span>
      <select
        aria-label="Ledger"
        className={styles.ledgerSelect}
        value={ledgerId}
        onChange={(event) => {
          event.target.blur();
          chooseLedger(event.target.value);
        }}
      >
        {ledgers?.map((ledger) => (
          <option key={ledger.id} value={ledger.id}>
            {ledger.name} · {ledger.period === 'month' ? 'Monthly' : 'Yearly'}
          </option>
        ))}
      </select>
    </label>
  );

  const dateChip = (
    <label className={styles.dateButton}>
      <Icon name="calendar" size={18} />
      <span>{forPayment && date !== today ? formatShortDate(date).replace(/ \d{4}$/, '') : formatDay(date, today)}</span>
      <span className={styles.visuallyHidden}>
        {rec ? 'Next payment' : forPayment ? 'First payment' : 'Date'}
      </span>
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
  );

  return (
    <div className={`${styles.quickAdd} ${forPayment ? styles.paymentMode : ''} ${lumpyInMonthly || canMovePast ? styles.paymentHints : ''}`}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <HapticButton wrapClassName={styles.cancelWrap} className={styles.cancel} onClick={onClose}>
          Cancel
        </HapticButton>
        <h1 id={QUICK_ADD_TITLE_ID} className={styles.title}>
          {rec ? 'Edit payment' : forPayment ? 'New payment' : editing ? 'Edit expense' : 'Add expense'}
        </h1>
        <HapticButton
          wrapClassName={styles.saveHeaderWrap}
          className={styles.saveHeader}
          aria-label={saveLabel}
          disabled={!canSave}
          onClick={() => void save()}
        >
          {existing ? 'Save' : 'Add'}
        </HapticButton>
      </header>

      {forPayment && (
        <div role="radiogroup" aria-label="Type" className={styles.kinds}>
          {KINDS.map((option) => (
            <HapticButton
              key={option}
              role="radio"
              aria-checked={kind === option}
              className={`${styles.kind} ${kind === option ? styles.kindOn : ''}`}
              onClick={() => setKind(option)}
            >
              {KIND_LABELS[option]}
            </HapticButton>
          ))}
        </div>
      )}

      {forPayment && (
        <label className={styles.paymentName}>
          <span className={styles.fieldLabel}>Name</span>
          <input
            type="text"
            placeholder="Name, e.g. Netflix or Rent"
            value={name}
            required
            maxLength={MAX_RECURRING_NAME_LENGTH}
            autoComplete="off"
            enterKeyHint="done"
            onFocus={() => setField('name')}
            onBlur={() => setField('amount')}
            onKeyDown={textKeyDown}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}

      <div className={styles.amountField}>
        <span className={styles.fieldLabel}>Amount</span>
        <HapticButton className={styles.amount} aria-label={`Amount: ${displayTypedAmount(amountText)}`} onClick={focusAmount}>
          <span aria-live="polite" className={amountText === '' ? styles.amountEmpty : undefined}>{displayTypedAmount(amountText)}</span>
          {field === 'amount' && <span className={styles.caret} aria-hidden="true" />}
        </HapticButton>
      </div>
      {rec && (
        <p className={styles.editNote}>
          <Icon name="repeat" size={14} />
          Changes start from the next payment
        </p>
      )}
      {source && source.deletedAt === null && onEditPayment && (
        <HapticButton wrapClassName={styles.sourceWrap} className={styles.source} onClick={() => onEditPayment(source.id)}>
          <span className={styles.sourceIcon}>
            <Icon name="repeat" size={17} />
          </span>
          <span className={styles.sourceText}>
            <span className={styles.sourceName}>Added by {source.name}</span>
            <span className={styles.sourceDetail}>Changes here are for this payment only</span>
          </span>
          <span className={styles.sourceLink}>Edit {source.name}</span>
        </HapticButton>
      )}



      {ledgerPicker}

      <AutoHeight>
        {showGrid ? (
          <div role="group" aria-label="Category" className={styles.grid} key="grid">
            {view?.categories.map(({ ledgerCategory, category }) => {
              const on = ledgerCategory.id === ledgerCategoryId;
              return (
                <HapticButton
                  key={ledgerCategory.id}
                  aria-pressed={on}
                  className={`${styles.tile} ${on ? styles.on : ''}`}
                  style={categoryStyle(category.colour)}
                  onClick={() => chooseCategory(ledgerCategory.id, on)}
                >
                  <CategoryIcon icon={category.icon} colour={category.colour} size="small" />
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
              </div>
            </div>
          )
        )}
      </AutoHeight>

      {!forPayment && (
        <div className={styles.row}>
          {dateChip}
          <label className={styles.note}>
            <Icon name="pencil" size={16} />
            <span className={styles.noteField}>
              <span className={styles.fieldLabel}>Note</span>
              <input
                type="text"
                placeholder="Optional"
                value={note}
                maxLength={MAX_NOTE_LENGTH}
                enterKeyHint="done"
                onFocus={() => setField('note')}
                onBlur={() => setField('amount')}
                onKeyDown={textKeyDown}
                onChange={(event) => setNote(event.target.value)}
              />
            </span>
          </label>

        </div>
      )}

      {forPayment && (
        <div className={styles.repeatPanel}>
          <div className={styles.repeatControls}>
            {dateChip}
            <label className={`${styles.endsButton} ${styles.everyButton}`}>
              <Icon name="repeat" size={16} />
              <strong>{describeEvery(every)}</strong>
              <Icon name="chevron-down" size={14} strokeWidth={2.5} />
              <select
                aria-label="How often"
                className={styles.ledgerSelect}
                value={every}
                onChange={(event) => {
                  event.target.blur();
                  setEvery(event.target.value as RecurringEvery);
                }}
              >
                {RECURRING_EVERY.map((option) => (
                  <option key={option} value={option}>
                    {describeEvery(option)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.endsButton}>
              <span className={styles.endsLabel}>Ends</span>
              <strong>{endDate === null ? 'Never' : formatShortDate(endDate)}</strong>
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
          {lumpyInMonthly && view && (
            <p className={styles.lumpWarning}>
              <Icon name="alert" size={14} />
              <span>
                {view.ledger.name} is monthly, so each payment counts in full when paid. Consider a yearly ledger.
              </span>
            </p>
          )}
          {canMovePast && (
            <label className={styles.movePast}>
              <input type="checkbox" checked={movePast} onChange={(event) => setMovePast(event.target.checked)} />
              <span>
                Also move its {editingRecurring?.pastPayments === 1 ? 'past payment' : `${editingRecurring?.pastPayments} past payments`} to{' '}
                {selected?.category.name}
              </span>
            </label>
          )}
        </div>
      )}

      <div className={styles.bottom}>
        {field === 'amount' && <Keypad className={styles.keys} onPress={press} />}
        {editing && field === 'amount' && (
          <HapticButton
            wrapClassName={styles.deleteWrap}
            className={styles.delete}
            aria-label="Delete expense"
            disabled={saving}
            onClick={() => void remove()}
          >
            <Icon name="trash" size={18} />
            Delete expense
          </HapticButton>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
