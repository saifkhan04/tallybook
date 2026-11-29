import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { listLedgerBudgets, listLedgerTotals, saveLedgerBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { getLedgerView } from '../../data/ledgers.ts';
import { listRecurring } from '../../data/recurring.ts';
import { ledgerBudget, ledgerTotal, nextPeriodKey, periodKey } from '../../domain/budget.ts';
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
 * The Set budget sheet, from this period or the next: the ledger's total (its
 * own amount, or its category budgets added up), then an optional budget for
 * each category. Category budgets are limits, so they needn't add up to the total.
 */
export function BudgetSheet({ ledgerId, today, onClose }: BudgetSheetProps) {
  const db = getDatabase();
  const data = useLiveQuery(async () => {
    const [view, budgets, totals, recurring] = await Promise.all([
      getLedgerView(db, ledgerId),
      listLedgerBudgets(db, ledgerId),
      listLedgerTotals(db, ledgerId),
      listRecurring(db),
    ]);
    return view ? { view, budgets, totals, recurring } : undefined;
  }, [db, ledgerId]);

  if (!data) return null;
  return <BudgetForm key={ledgerId} {...data} today={today} onClose={onClose} />;
}

type FormProps = Omit<BudgetSheetProps, 'ledgerId'> & {
  view: NonNullable<Awaited<ReturnType<typeof getLedgerView>>>;
  budgets: Awaited<ReturnType<typeof listLedgerBudgets>>;
  totals: Awaited<ReturnType<typeof listLedgerTotals>>;
  recurring: Awaited<ReturnType<typeof listRecurring>>;
};

function BudgetForm({ view, budgets, totals, recurring, today, onClose }: FormProps) {
  const db = getDatabase();
  const { period } = view.ledger;
  const thisKey = periodKey(period, today);
  const nextKey = nextPeriodKey(period, thisKey);
  const ids = view.categories.map((c) => c.ledgerCategory.id);

  // Amounts start as the budgets in force this period.
  const [initial] = useState(() => ledgerBudget(budgets, ids, thisKey).byCategory);
  const [initialTotal] = useState(() => ledgerTotal(totals, budgets, view.ledger.id, ids, thisKey));
  const [amounts, setAmounts] = useState<Map<Id, Pence>>(() => new Map(initial));
  const [ownTotal, setOwnTotal] = useState(initialTotal.amount);
  const [auto, setAuto] = useState(initialTotal.auto);
  const [startsFrom, setStartsFrom] = useState(thisKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Slider ranges are fixed when the sheet opens, so a slider doesn't rescale under the finger.
  const [sliderMax] = useState(() => {
    const floor = period === 'month' ? 100_000 : 500_000;
    return new Map(ids.map((id) => [id, Math.max(floor, Math.ceil(((initial.get(id) ?? 0) * 2) / 10_000) * 10_000)]));
  });

  const categoriesTotal = [...amounts.values()].reduce((sum, amount) => sum + amount, 0);
  const withBudget = ids.filter((id) => (amounts.get(id) ?? 0) > 0).length;
  const total = auto ? categoriesTotal : ownTotal;
  const changed =
    ids.some((id) => amounts.get(id) !== initial.get(id)) ||
    startsFrom !== thisKey ||
    auto !== initialTotal.auto ||
    (!auto && ownTotal !== initialTotal.amount);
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
      await saveLedgerBudgets(db, view.ledger.id, { total: { amount: total, auto }, categories: amounts }, startsFrom, new Date());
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
        <p className={styles.totalLabel}>
          {period === 'month' ? 'Total you can spend each month' : 'Total you can spend in the year'}
        </p>
        <AmountField
          className={styles.totalAmount}
          label="Total budget"
          empty="No total"
          amount={total}
          onChange={(value) => {
            // Typing a total of your own stops adding up the categories.
            setOwnTotal(value);
            setAuto(false);
          }}
        />
        <label className={styles.autoRow}>
          <span className={styles.autoText}>
            <span className={styles.autoName}>Add up category budgets</span>
            <span className={styles.hint}>
              {auto
                ? `${withBudget === 1 ? '1 category' : `${withBudget} categories`} · updates as you change them`
                : `Categories add up to ${shortPounds(categoriesTotal)}`}
            </span>
          </span>
          <input
            ref={(input) => input?.setAttribute('switch', '')}
            type="checkbox"
            role="switch"
            className={styles.switch}
            checked={auto}
            onChange={(event) => {
              // Turning it off keeps the sum as the total, ready to change.
              if (!event.target.checked) setOwnTotal(categoriesTotal);
              setAuto(event.target.checked);
            }}
          />
        </label>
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

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Category budgets</h2>
        <span className={styles.hint}>optional</span>
      </div>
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
                <AmountField
                  label={`${category.name} budget`}
                  empty="No budget"
                  amount={amount}
                  onChange={(value) => setAmount(id, value)}
                />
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
      <p className={styles.footer}>
        Each is the most that category can take; they don't have to add up to the total.
        {withBudget > 0 && ` Set: ${shortPounds(categoriesTotal)} across ${withBudget} of ${ids.length}.`}
        {!auto && total > 0 && categoriesTotal > total && ' That\u2019s more than the total, which is fine.'}
      </p>
      <p className={styles.footer}>Sliders move in £5 steps. Tap an amount to type it exactly. 0 means no budget.</p>
    </div>
  );
}

interface AmountFieldProps {
  label: string;
  className?: string | undefined;
  /** Shown instead of £0. */
  empty?: string | undefined;
  amount: Pence;
  onChange: (amount: Pence) => void;
}

/** An amount that shows as "£220" and turns into a number field when tapped. */
function AmountField({ label, amount, onChange, className, empty }: AmountFieldProps) {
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
      className={className ?? styles.amount}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      placeholder={empty}
      value={text ?? (amount === 0 && empty ? '' : shortPounds(amount))}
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
