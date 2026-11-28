import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { addExpense } from '../../data/expenses.ts';
import { getLedgerView, type LedgerCategoryView } from '../../data/ledgers.ts';
import { formatDay, isIsoDate, type IsoDate } from '../../domain/dates.ts';
import { cleanNote, MAX_NOTE_LENGTH } from '../../domain/expense.ts';
import type { Expense, Id } from '../../domain/model.ts';
import { displayTypedAmount, formatPence, parseAmount, pressKey, type KeypadKey } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { hapticTap } from '../../ui/haptics.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Keypad } from '../../ui/Keypad.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './QuickAddSheet.module.css';

export const QUICK_ADD_TITLE_ID = 'quick-add-title';

export interface QuickAddSheetProps {
  ledgerId: Id;
  today: IsoDate;
  onClose: () => void;
  onSaved?: (expense: Expense) => void;
}

const TYPED_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.']);

/** The quick add sheet: amount, category, optional subcategory, date and note. */
export function QuickAddSheet({ ledgerId, today, onClose, onSaved }: QuickAddSheetProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getLedgerView(db, ledgerId), [db, ledgerId]);

  const [amountText, setAmountText] = useState('');
  const [ledgerCategoryId, setLedgerCategoryId] = useState<Id | null>(null);
  const [subcategoryId, setSubcategoryId] = useState<Id | null>(null);
  const [date, setDate] = useState<IsoDate>(today);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseAmount(amountText) ?? 0;
  const selected = view?.categories.find((c) => c.ledgerCategory.id === ledgerCategoryId);
  const canSave = amount > 0 && selected !== undefined && !saving;

  // Keeps showing the last category's subcategories while the row slides shut.
  const hasSubcategories = selected !== undefined && selected.subcategories.length > 0;
  const [shown, setShown] = useState<LedgerCategoryView | undefined>(undefined);
  if (hasSubcategories && shown !== selected) setShown(selected);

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
    hapticTap();
    setSaving(true);
    setError(null);
    try {
      const expense = await addExpense(
        db,
        { ledgerCategoryId: selected.ledgerCategory.id, subcategoryId, amount, date, note: cleanNote(note) },
        new Date(),
      );
      onSaved?.(expense);
      onClose();
    } catch {
      setError("Couldn't save. Please try again.");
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
          Add expense
        </h1>
        {view && <span className={styles.ledger}>{view.ledger.name}</span>}
      </header>

      <p className={styles.amount} aria-live="polite" aria-label={`Amount: ${displayTypedAmount(amountText)}`}>
        {displayTypedAmount(amountText)}
      </p>

      <div role="group" aria-labelledby="qa-category" className={styles.group}>
        <p id="qa-category" className={styles.label}>
          Category
        </p>
        <div className={styles.scroller}>
          <div className={styles.categories}>
            {view?.categories.map(({ ledgerCategory, category }) => {
              const on = ledgerCategory.id === ledgerCategoryId;
              return (
                <button
                  key={ledgerCategory.id}
                  type="button"
                  aria-pressed={on}
                  className={`${styles.categoryChip} ${on ? styles.on : ''}`}
                  style={categoryStyle(category.colour)}
                  onClick={() => {
                    hapticTap();
                    setLedgerCategoryId(ledgerCategory.id);
                    if (!on) setSubcategoryId(null);
                  }}
                >
                  <CategoryIcon icon={category.icon} colour={category.colour} size="small" />
                  {category.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className={`${styles.reveal} ${hasSubcategories ? styles.open : ''}`} inert={!hasSubcategories}>
        <div className={styles.revealInner}>
          {shown && (
            <div role="group" aria-labelledby="qa-subcategory" className={styles.group}>
              <p id="qa-subcategory" className={styles.label}>
                Subcategory <span className={styles.optional}>(optional)</span>
              </p>
              <div className={styles.subcategories} style={categoryStyle(shown.category.colour)}>
                {shown.subcategories.map((sub) => {
                  const on = sub.id === subcategoryId;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      aria-pressed={on}
                      className={`${styles.subChip} ${on ? styles.on : ''}`}
                      onClick={() => {
                        hapticTap();
                        setSubcategoryId(on ? null : sub.id);
                      }}
                    >
                      {sub.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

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
            onChange={(event) => {
              if (isIsoDate(event.target.value)) setDate(event.target.value);
            }}
          />
        </label>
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

      <div className={styles.bottom}>
        <Keypad onPress={press} />

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <button type="button" className={styles.save} disabled={!canSave} onClick={() => void save()}>
          {amount > 0 ? `Save ${formatPence(amount)}` : 'Save'}
        </button>
      </div>
    </div>
  );
}
