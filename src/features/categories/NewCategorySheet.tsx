import { useState } from 'react';
import { CategoryChangeError, createCategory } from '../../data/categories.ts';
import { getDatabase } from '../../data/db.ts';
import { describeNameProblem } from '../../domain/category.ts';
import { CATEGORY_COLOURS, type CategoryColour, type Id, type RecurringKind } from '../../domain/model.ts';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './Categories.module.css';
import { REPEATS_HINT, RepeatsPicker } from './RepeatsPicker.tsx';

export const NEW_CATEGORY_TITLE_ID = 'new-category-title';

export interface NewCategorySheetProps {
  onClose: () => void;
  /** After adding, with the new category, so its editor can open for subcategories. */
  onCreated: (categoryId: Id) => void;
}

/** Adds a category to the shared list: name, icon, colour and whether it repeats. */
export function NewCategorySheet({ onClose, onCreated }: NewCategorySheetProps) {
  const db = getDatabase();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('target');
  const [colour, setColour] = useState<CategoryColour>('indigo');
  const [recurring, setRecurring] = useState<RecurringKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const category = await createCategory(db, { name, icon, colour, recurring }, new Date());
      onCreated(category.id);
    } catch (error) {
      setProblem(
        error instanceof CategoryChangeError && error.problem !== 'recurring-running' && error.problem !== 'not-found'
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
      <p id="new-category-repeats" className={styles.label}>
        Repeats
      </p>
      <RepeatsPicker labelledBy="new-category-repeats" value={recurring} onChange={setRecurring} />
      <p className={styles.hint}>{REPEATS_HINT}</p>
      <HapticButton className={styles.primary} disabled={saving || name.trim() === ''} onClick={() => void add()}>
        Add category
      </HapticButton>
    </div>
  );
}
