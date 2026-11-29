import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { CategoryChangeError, createCategory } from '../../data/categories.ts';
import { getDatabase } from '../../data/db.ts';
import { listLedgers } from '../../data/ledgers.ts';
import { describeNameProblem } from '../../domain/category.ts';
import { CATEGORY_COLOURS, type CategoryColour, type Id } from '../../domain/model.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './Categories.module.css';

export const NEW_CATEGORY_TITLE_ID = 'new-category-title';

export interface NewCategorySheetProps {
  /** The ledger on home, chosen to start with. */
  ledgerId: Id;
  onClose: () => void;
  /** After adding, with the new category, so its editor can open for subcategories. */
  onCreated: (categoryId: Id) => void;
}

/** Adds a one-off category to the shared list (name, icon, colour) and to the ledgers chosen. */
export function NewCategorySheet({ ledgerId, onClose, onCreated }: NewCategorySheetProps) {
  const db = getDatabase();
  const ledgers = useLiveQuery(() => listLedgers(db), [db]);
  const [ledgerIds, setLedgerIds] = useState<Id[]>([ledgerId]);
  const toggleLedger = (id: Id) =>
    setLedgerIds((current) => (current.includes(id) ? current.filter((l) => l !== id) : [...current, id]));
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('target');
  const [colour, setColour] = useState<CategoryColour>('indigo');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const category = await createCategory(db, { name, icon, colour }, ledgerIds, new Date());
      onCreated(category.id);
    } catch (error) {
      setProblem(
        error instanceof CategoryChangeError &&
          (error.problem === 'name-missing' ||
            error.problem === 'name-taken' ||
            error.problem === 'name-too-long' ||
            error.problem === 'name-reserved')
          ? describeNameProblem(error.problem, 'category')
          : "Couldn't add it. Please try again.",
      );
      setSaving(false);
    }
  };

  return (
    <div className={styles.sheet}>
      <header className={styles.sheetHeader} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <button type="button" className={styles.cancel} onClick={onClose}>
          Cancel
        </button>
        <h1 id={NEW_CATEGORY_TITLE_ID} className={styles.sheetTitle}>
          New category
        </h1>
        <span />
      </header>

      <div className={styles.nameRow} style={categoryStyle(colour)}>
        <span className={styles.bigIcon}>
          <Icon name={icon} size={28} />
        </span>
        <label className={styles.field}>
          Name
          <input
            className={styles.input}
            value={name}
            maxLength={60}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </div>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <p className={styles.label}>Icon</p>
      <IconPicker label="Icon" value={icon} colour={colour} onChange={setIcon} />
      <p className={styles.label}>Colour</p>
      <ColourPicker label="Colour" colours={CATEGORY_COLOURS} value={colour} onChange={setColour} />
      <p id="new-category-ledgers" className={styles.label}>
        Add to
      </p>
      <div role="group" aria-labelledby="new-category-ledgers" className={styles.chips}>
        {ledgers?.map((ledger) => {
          const on = ledgerIds.includes(ledger.id);
          return (
            <HapticButton
              key={ledger.id}
              aria-pressed={on}
              className={`${styles.ledgerChip} ${on ? styles.ledgerChipOn : ''}`}
              onClick={() => toggleLedger(ledger.id)}
            >
              <CategoryIcon icon={ledger.icon} colour={ledger.colour} size="tiny" />
              {ledger.name}
              {on && <Icon name="check" size={14} strokeWidth={3} />}
            </HapticButton>
          );
        })}
      </div>
      <p className={styles.hint}>{ledgerIds.length === 0 ? 'It will wait under "In no ledger" until you add it to one.' : 'Set its budget on the ledger’s home.'}</p>
      <HapticButton className={styles.primary} disabled={saving || name.trim() === ''} onClick={() => void add()}>
        Add category
      </HapticButton>
    </div>
  );
}
