import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type KeyboardEvent } from 'react';
import { getDatabase } from '../../data/db.ts';
import { LedgerChangeError } from '../../data/ledgerSettings.ts';
import {
  choiceKey,
  choiceName,
  createLedger,
  getNewLedgerView,
  suggestLedgerName,
  templateChoices,
  TYPED_CATEGORY_ICON,
  type CategoryChoice,
  type NewLedgerView,
} from '../../data/newLedger.ts';
import { cleanName, describeNameProblem, MAX_NAME_LENGTH } from '../../domain/category.ts';
import { CATEGORY_COLOURS, type CategoryColour, type Id, type Period } from '../../domain/model.ts';
import type { LedgerTemplate } from '../../domain/templates.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ColourPicker, IconPicker } from '../../ui/Pickers.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import shared from './LedgerSettings.module.css';
import styles from './NewLedger.module.css';

export const NEW_LEDGER_TITLE_ID = 'new-ledger-title';

export interface NewLedgerSheetProps {
  onClose: () => void;
  /** After making it, so its home can open. */
  onCreated: (ledgerId: Id) => void;
}

const SCRATCH = 'scratch';
const PERIODS: readonly { value: Period; label: string }[] = [
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

/** What the second step holds while it's being filled in. */
interface Setup {
  name: string;
  icon: string;
  colour: CategoryColour;
  period: Period;
  /** Keys of the chosen categories, in the order the ledger will have them. */
  chosen: string[];
  /** Categories named here, not in the shared list yet. */
  typed: CategoryChoice[];
}

function setupFrom(view: NewLedgerView, template: LedgerTemplate | undefined): Setup {
  if (!template) return { name: '', icon: 'target', colour: 'teal', period: 'month', chosen: [], typed: [] };
  return {
    name: suggestLedgerName(template.name, view.ledgerNames),
    icon: template.icon,
    colour: template.colour,
    period: template.period,
    chosen: templateChoices(view, template).map(choiceKey),
    typed: [],
  };
}

const describeTemplate = (template: LedgerTemplate) =>
  `${template.categories.length} categories: ${template.categories.join(', ')}`;

function choiceLook(choice: CategoryChoice): { icon: string; colour: CategoryColour } {
  if (choice.kind === 'saved') return choice.category;
  if (choice.kind === 'starter') return choice.template;
  return { icon: TYPED_CATEGORY_ICON, colour: 'slate' };
}

const sameName = (a: string, b: string) =>
  cleanName(a).toLocaleLowerCase('en-GB') === cleanName(b).toLocaleLowerCase('en-GB');

const blurOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === 'Enter') event.currentTarget.blur();
};

/**
 * Makes a ledger in two steps: pick a template (or start from scratch), then
 * set its name, icon, colour, period and categories from the shared list.
 */
export function NewLedgerSheet({ onClose, onCreated }: NewLedgerSheetProps) {
  const db = getDatabase();
  const view = useLiveQuery(() => getNewLedgerView(db), [db]);
  const [templateKey, setTemplateKey] = useState<string>('everyday');
  const [setup, setSetup] = useState<Setup | null>(null);
  // The name typed into the New category chip, or null while it shows as a button.
  const [newName, setNewName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!view) return null;

  if (!setup) {
    const options = [...view.templates.map((t) => ({ key: t.key, template: t })), { key: SCRATCH, template: undefined }];
    return (
      <div key="templates" className={styles.sheet}>
        <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
          <button type="button" className={styles.headerButton} onClick={onClose}>
            Cancel
          </button>
          <h1 id={NEW_LEDGER_TITLE_ID} className={styles.title}>
            New ledger
          </h1>
          <span />
        </header>
        <p className={styles.intro}>
          Start from a template. You can change the name, period and categories on the next step, and any time after.
        </p>
        <div role="radiogroup" aria-label="Template" className={styles.templates}>
          {options.map(({ key, template }) => {
            const on = key === templateKey;
            return (
              <HapticButton
                key={key}
                role="radio"
                aria-checked={on}
                wrapClassName={styles.templateWrap}
                className={`${styles.template} ${on ? styles.templateOn : ''} ${template ? '' : styles.scratch}`}
                onClick={() => setTemplateKey(key)}
              >
                <CategoryIcon icon={template?.icon ?? 'plus'} colour={template?.colour ?? 'slate'} />
                <span className={styles.templateText}>
                  <span className={styles.templateName}>
                    {template?.name ?? 'Start from scratch'}
                    {template && (
                      <span className={styles.periodTag}>{template.period === 'month' ? 'Monthly' : 'Yearly'}</span>
                    )}
                  </span>
                  <span className={styles.templateDetail}>
                    {template ? describeTemplate(template) : 'No categories yet: pick your own'}
                  </span>
                </span>
                <span className={`${styles.radio} ${on ? styles.radioOn : ''}`} aria-hidden="true">
                  {on && <Icon name="check" size={14} strokeWidth={3.5} />}
                </span>
              </HapticButton>
            );
          })}
        </div>
        <HapticButton
          className={styles.primary}
          onClick={() => setSetup(setupFrom(view, view.templates.find((t) => t.key === templateKey)))}
        >
          Next
        </HapticButton>
      </div>
    );
  }

  const all = [...view.options, ...setup.typed];
  const chosen = new Set(setup.chosen);
  const change = (changes: Partial<Setup>) => setSetup({ ...setup, ...changes });
  const toggle = (key: string) =>
    change({ chosen: chosen.has(key) ? setup.chosen.filter((k) => k !== key) : [...setup.chosen, key] });

  const addTyped = () => {
    const name = cleanName(newName ?? '');
    setNewName(null);
    if (name === '') return;
    // A name already offered chooses that category instead of making a second one.
    const match = all.find((o) => sameName(choiceName(o), name));
    if (match) {
      if (!chosen.has(choiceKey(match))) change({ chosen: [...setup.chosen, choiceKey(match)] });
      return;
    }
    const typed: CategoryChoice = { kind: 'typed', name };
    change({ typed: [...setup.typed, typed], chosen: [...setup.chosen, choiceKey(typed)] });
  };

  const create = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const choices = setup.chosen.flatMap((key) => all.filter((o) => choiceKey(o) === key));
      const { name, icon, colour, period } = setup;
      const ledger = await createLedger(db, { name, icon, colour, period }, choices, new Date());
      onCreated(ledger.id);
    } catch (error) {
      setProblem(
        error instanceof LedgerChangeError &&
          (error.problem === 'name-missing' ||
            error.problem === 'name-taken' ||
            error.problem === 'name-too-long' ||
            error.problem === 'name-reserved')
          ? describeNameProblem(error.problem, 'ledger')
          : "Couldn't make it. Please try again.",
      );
      setSaving(false);
    }
  };

  const name = cleanName(setup.name);
  const count = setup.chosen.length;

  return (
    <div key="setup" className={styles.sheet}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <button
          type="button"
          className={`${styles.headerButton} ${styles.back}`}
          onClick={() => {
            setSetup(null);
            setProblem(null);
          }}
        >
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Templates
        </button>
        <h1 id={NEW_LEDGER_TITLE_ID} className={styles.title}>
          New ledger
        </h1>
        <span />
      </header>

      <div className={shared.nameRow} style={categoryStyle(setup.colour)}>
        <span className={shared.bigIcon}>
          <Icon name={setup.icon} size={28} />
        </span>
        <label className={shared.field}>
          Name
          <input
            className={shared.input}
            value={setup.name}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="For example, Japan 2027"
            onChange={(event) => change({ name: event.target.value })}
            onKeyDown={blurOnEnter}
          />
        </label>
      </div>

      <p className={shared.label}>Icon</p>
      <IconPicker label="Icon" value={setup.icon} colour={setup.colour} onChange={(icon) => change({ icon })} />
      <p className={shared.label}>Colour</p>
      <ColourPicker
        label="Colour"
        colours={CATEGORY_COLOURS}
        value={setup.colour}
        onChange={(colour) => change({ colour })}
      />

      <p id="new-ledger-period" className={shared.label}>
        Budget period
      </p>
      <div role="radiogroup" aria-labelledby="new-ledger-period" className={shared.segmented}>
        {PERIODS.map((option) => {
          const on = option.value === setup.period;
          return (
            <HapticButton
              key={option.value}
              role="radio"
              aria-checked={on}
              className={`${shared.segment} ${on ? shared.segmentOn : ''}`}
              onClick={() => change({ period: option.value })}
            >
              {option.label}
            </HapticButton>
          );
        })}
      </div>
      <p className={shared.hint}>
        {setup.period === 'month'
          ? 'Monthly: a budget for each month.'
          : 'Yearly: one budget for January to December.'}{' '}
        It can’t be changed once the ledger has spending.
      </p>

      <div className={styles.categoriesHead}>
        <p id="new-ledger-categories" className={shared.label}>
          Categories
        </p>
        <span className={styles.count}>{count === 0 ? 'None chosen' : `${count} chosen`}</span>
      </div>
      <p className={`${shared.hint} ${styles.categoriesHint}`}>
        From your shared list. Each ledger keeps its own spending, so Transport here never adds to another ledger’s
        Transport.
      </p>
      <div role="group" aria-labelledby="new-ledger-categories" className={styles.chips}>
        {all.map((choice) => {
          const key = choiceKey(choice);
          const on = chosen.has(key);
          const look = choiceLook(choice);
          return (
            <HapticButton
              key={key}
              aria-pressed={on}
              className={`${styles.chip} ${on ? styles.chipOn : ''}`}
              onClick={() => toggle(key)}
            >
              <CategoryIcon icon={look.icon} colour={look.colour} size="tiny" />
              {choiceName(choice)}
              {on && <Icon name="check" size={14} strokeWidth={3} />}
            </HapticButton>
          );
        })}
        {newName === null ? (
          <HapticButton className={`${styles.chip} ${styles.newChip}`} onClick={() => setNewName('')}>
            <Icon name="plus" size={15} strokeWidth={2.5} />
            New category
          </HapticButton>
        ) : (
          <input
            className={styles.newInput}
            aria-label="New category name"
            placeholder="Name"
            value={newName}
            maxLength={MAX_NAME_LENGTH}
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setNewName(event.target.value)}
            onBlur={addTyped}
            onKeyDown={blurOnEnter}
          />
        )}
      </div>
      {setup.typed.length > 0 && (
        <p className={shared.hint}>New categories join your shared list. Give them an icon in Settings › Categories.</p>
      )}

      <div className={styles.footer}>
        {problem && (
          <p className={shared.problem} role="alert">
            {problem}
          </p>
        )}
        <HapticButton
          className={styles.primary}
          disabled={saving || name === '' || count === 0}
          onClick={() => void create()}
        >
          {name === '' ? 'Create ledger' : `Create ${name}`}
        </HapticButton>
        <p className={styles.footerHint}>
          {name === ''
            ? 'Give it a name first.'
            : count === 0
              ? 'Choose at least one category.'
              : 'It opens on its home, ready for you to set a budget.'}
        </p>
      </div>
    </div>
  );
}
