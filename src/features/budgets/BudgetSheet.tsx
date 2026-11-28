import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { listLedgerBudgets, saveBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { getLedgerView } from '../../data/ledgers.ts';
import { listRecurring } from '../../data/recurring.ts';
import { ledgerBudget, nextPeriodKey, periodKey } from '../../domain/budget.ts';
import { formatMonth, type IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence, parseAmount, type Pence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './BudgetSheet.module.css';

export const BUDGET_SHEET_TITLE_ID = 'budget-sheet-title';

export interface BudgetSheetProps {
  ledgerId: Id;
  today: IsoDate;
  onClose: () => void;
}

/** £5, in pence: the slider step. */
const STEP = 500;

/** Whole pounds with no pence when there are none: "£1,850" or "£2.99". */
const shortPounds = (amount: Pence) => (amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatPence(amount));

/**
 * The Set budget sheet: one amount per category, from this period or the next.
 * The ledger's total is always the sum of its categories.
 */
export function BudgetSheet({ ledgerId, today, onClose }: BudgetSheetProps) {
  const db = getDatabase();
  const data = useLiveQuery(async () => {
    const [view, budgets, recurring] = await Promise.all([
      getLedgerView(db, ledgerId),
      listLedgerBudgets(db, ledgerId),
      listRecurring(db),
    ]);
    return view ? { view, budgets, recurring } : undefined;
  }, [db, ledgerId]);

  if (!data) return null;
  return <BudgetForm key={ledgerId} {...data} today={today} onClose={onClose} />;
}

type FormProps = Omit<BudgetSheetProps, 'ledgerId'> & {
  view: NonNullable<Awaited<ReturnType<typeof getLedgerView>>>;
  budgets: Awaited<ReturnType<typeof listLedgerBudgets>>;
  recurring: Awaited<ReturnType<typeof listRecurring>>;
};

function BudgetForm({ view, budgets, recurring, today, onClose }: FormProps) {
  const db = getDatabase();
  const { period } = view.ledger;
  const thisKey = periodKey(period, today);
  const nextKey = nextPeriodKey(period, thisKey);
  const ids = view.categories.map((c) => c.ledgerCategory.id);

  // Amounts start as the budgets in force this period.
  const [initial] = useState(() => ledgerBudget(budgets, ids, thisKey).byCategory);
  const [amounts, setAmounts] = useState<Map<Id, Pence>>(() => new Map(initial));
  const [startsFrom, setStartsFrom] = useState(thisKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Slider ranges are fixed when the sheet opens, so a slider doesn't rescale under the finger.
  const [sliderMax] = useState(() => {
    const floor = period === 'month' ? 100_000 : 500_000;
    return new Map(ids.map((id) => [id, Math.max(floor, Math.ceil(((initial.get(id) ?? 0) * 2) / 10_000) * 10_000)]));
  });

  const total = [...amounts.values()].reduce((sum, amount) => sum + amount, 0);
  const changed = ids.some((id) => amounts.get(id) !== initial.get(id)) || startsFrom !== thisKey;
  const setAmount = (id: Id, amount: Pence) => setAmounts((current) => new Map(current).set(id, amount));

  const label = (key: string) => (period === 'month' ? formatMonth(key).split(' ')[0]!.slice(0, 3) : key);
  const unit = period === 'month' ? 'month' : 'year';

  // What's already scheduled in Bills and Subscriptions, as a guide.
  const scheduled = (ledgerCategoryId: Id) => {
    const amount = recurring
      .filter((r) => r.ledgerCategoryId === ledgerCategoryId && !r.paused && r.every === period)
      .filter((r) => r.endDate === null || r.endDate >= today)
      .reduce((sum, r) => sum + r.amount, 0);
    return amount > 0 ? `Scheduled: ${formatPence(amount)} a ${unit}` : null;
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveBudgets(db, amounts, startsFrom, new Date());
      onClose();
    } catch {
      setError("Couldn't save. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className={styles.sheet}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Cancel
        </button>
        <h1 id={BUDGET_SHEET_TITLE_ID} className={styles.title}>
          {period === 'month' ? 'Monthly budget' : 'Yearly budget'}
        </h1>
        <HapticButton
          wrapClassName={styles.saveWrap}
          className={`${styles.textButton} ${styles.save}`}
          disabled={!changed || saving}
          onClick={() => void save()}
        >
          Save
        </HapticButton>
      </header>

      <section className={styles.card} aria-label="Total">
        <p className={styles.totalLabel}>{period === 'month' ? 'Total for each month' : 'Total for the year'}</p>
        <p className={styles.total}>{formatPence(total)}</p>
        <div className={styles.allocation} role="img" aria-label={`${formatPence(total)} across ${ids.length} categories`}>
          {total > 0 ? (
            view.categories.map(({ ledgerCategory, category }) => {
              const amount = amounts.get(ledgerCategory.id) ?? 0;
              return amount > 0 ? (
                <span key={ledgerCategory.id} style={{ ...categoryStyle(category.colour), flexGrow: amount }} />
              ) : null;
            })
          ) : (
            <span className={styles.allocationEmpty} />
          )}
        </div>
      </section>

      <section className={styles.card} aria-labelledby="applies-from">
        <p id="applies-from" className={styles.cardLabel}>
          Applies from
        </p>
        <div role="group" aria-labelledby="applies-from" className={styles.segmented}>
          {[
            [thisKey, `This ${unit} · ${label(thisKey)}`],
            [nextKey, `Next ${unit} · ${label(nextKey)}`],
          ].map(([key, text]) => (
            <HapticButton
              key={key}
              aria-pressed={startsFrom === key}
              className={`${styles.segment} ${startsFrom === key ? styles.segmentOn : ''}`}
              onClick={() => setStartsFrom(key!)}
            >
              {text}
            </HapticButton>
          ))}
        </div>
        <p className={styles.note}>Past {unit}s keep the budgets they had.</p>
      </section>

      <ul className={`${styles.card} ${styles.categories}`}>
        {view.categories.map(({ ledgerCategory, category }) => {
          const id = ledgerCategory.id;
          const amount = amounts.get(id) ?? 0;
          const hint = scheduled(id);
          return (
            <li key={id} className={styles.category} style={categoryStyle(category.colour)}>
              <div className={styles.categoryRow}>
                <CategoryIcon icon={category.icon} colour={category.colour} size="small" />
                <span className={styles.categoryText}>
                  <span className={styles.categoryName}>{category.name}</span>
                  {hint && <span className={styles.hint}>{hint}</span>}
                </span>
                <AmountField label={`${category.name} budget`} amount={amount} onChange={(value) => setAmount(id, value)} />
              </div>
              <input
                type="range"
                className={styles.slider}
                aria-label={`${category.name} budget slider`}
                min={0}
                max={Math.max(sliderMax.get(id) ?? 0, amount)}
                step={STEP}
                value={amount}
                onChange={(event) => setAmount(id, Number(event.target.value))}
              />
            </li>
          );
        })}
      </ul>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <p className={styles.footer}>Sliders move in £5 steps. Tap an amount to type it exactly. 0 means no budget.</p>
    </div>
  );
}

interface AmountFieldProps {
  label: string;
  amount: Pence;
  onChange: (amount: Pence) => void;
}

/** An amount that shows as "£220" and turns into a number field when tapped. */
function AmountField({ label, amount, onChange }: AmountFieldProps) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text !== null) {
      const parsed = parseAmount(text === '' ? '0' : text.replace(/[£,\s]/g, ''));
      if (parsed !== null) onChange(parsed);
    }
    setText(null);
  };
  return (
    <input
      className={styles.amount}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      value={text ?? shortPounds(amount)}
      onFocus={(event) => {
        setText(amount === 0 ? '' : String(amount / 100));
        requestAnimationFrame(() => event.target.select());
      }}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}
