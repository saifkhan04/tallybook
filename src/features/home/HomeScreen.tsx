import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useState } from 'react';
import { listLedgerBudgets, listLedgerTotals } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { hideBudgetPrompt, isBudgetPromptHidden } from '../../data/deviceSettings.ts';
import { firstExpenseDate, listExpensesBetween } from '../../data/expenses.ts';
import { getLedgerView } from '../../data/ledgers.ts';
import { reorderLedgerCategories } from '../../data/ledgerSettings.ts';
import { listRecurring } from '../../data/recurring.ts';
import {
  ledgerBudget,
  ledgerTotal,
  nextPeriodKey,
  periodKey,
  previousPeriodKey,
  progress,
  spentByCategory,
  type PeriodKey,
} from '../../domain/budget.ts';
import type { IsoDate } from '../../domain/dates.ts';
import { isSubscriptions, type Id } from '../../domain/model.ts';
import { recurringStatus } from '../../domain/recurring.ts';
import { formatPence, sumPence } from '../../domain/money.ts';
import { periodOfKey } from '../../domain/period.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { BudgetCard, NoBudgetCard } from './BudgetCard.tsx';
import { CategoryTiles } from './CategoryTiles.tsx';
import styles from './HomeScreen.module.css';
import { PERIOD_PICKER_TITLE_ID, PeriodPicker } from './PeriodPicker.tsx';

export interface HomeScreenProps {
  ledgerId: Id;
  today: IsoDate;
  /** Opens the ledger switcher. */
  onSwitchLedger: () => void;
  /** Opens the Set budget sheet for this ledger. */
  onSetBudget: () => void;
  /** The month (or year) picked with the arrows, and the ledger it was picked on; kept by the app so it survives leaving home. */
  picked: PickedPeriod | null;
  onPick: (picked: PickedPeriod) => void;
  /** Opens a category's detail for the period shown. */
  onOpenCategory: (ledgerCategoryId: Id, period: PeriodKey) => void;
}

/** A period chosen with home's arrows, for one ledger. */
export interface PickedPeriod {
  ledgerId: Id;
  key: PeriodKey;
}

/**
 * One ledger's month (or year, for a yearly ledger): what's left of the
 * budget, and each category's spending. The full list of expenses is in Transactions.
 */
export function HomeScreen({
  ledgerId,
  today,
  onSwitchLedger,
  onSetBudget,
  picked,
  onPick,
  onOpenCategory,
}: HomeScreenProps) {
  const db = getDatabase();
  // Switching ledger goes back to the current month (or year).
  const pickedKey = picked?.ledgerId === ledgerId ? picked.key : null;

  // Everything home shows comes from one query, so switching ledger or month
  // swaps it all at once: what's on screen stays until the new data is ready,
  // instead of mixing the two for a moment.
  const data = useLiveQuery(async () => {
    // Archived categories too: an earlier month can still have their spending and budget.
    const view = await getLedgerView(db, ledgerId, { includeArchived: true });
    if (!view) return undefined;
    const ledgerPeriod = view.ledger.period;
    const currentKey = periodKey(ledgerPeriod, today);
    const key = pickedKey ?? currentKey;
    const period = periodOfKey(ledgerPeriod, key);
    const [expenses, budgets, totals, firstDate, recurring] = await Promise.all([
      listExpensesBetween(db, ledgerId, period.first, period.last),
      listLedgerBudgets(db, ledgerId),
      listLedgerTotals(db, ledgerId),
      firstExpenseDate(db, ledgerId),
      listRecurring(db),
    ]);
    // Where payments still run, so Subscriptions shows while it has any.
    const running = new Set(recurring.filter((r) => recurringStatus(r, today) !== 'ended').map((r) => r.ledgerCategoryId));
    // The arrows go back as far as the first expense or budget.
    const starts = [currentKey, ...budgets.map((b) => b.startsFrom), ...totals.map((t) => t.startsFrom)];
    if (firstDate) starts.push(periodKey(ledgerPeriod, firstDate));
    const earliestKey = starts.reduce((min, k) => (k < min ? k : min));
    return { ledgerId, key, currentKey, earliestKey, view, period, expenses, budgets, totals, running };
  }, [db, ledgerId, today, pickedKey]);

  const [editingLedger, setEditingLedger] = useState<Id | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [promptHidden, setPromptHidden] = useState(() => new Set<Id>());
  const [choosingPeriod, setChoosingPeriod] = useState(false);
  if (!data) return null;

  const { view, period, expenses, budgets, totals, key, currentKey, earliestKey, running } = data;
  const shownLedgerId = data.ledgerId;
  const ledgerPeriod = view.ledger.period;
  const isCurrent = key === currentKey;
  const unit = ledgerPeriod === 'month' ? 'month' : 'year';

  // "Spent in November" for a month, "Spent in 2026" for a year.
  const spentIn = period.label.split(' ')[0];
  const total = sumPence(expenses.map((e) => e.amount));
  const count = expenses.length;
  const ledgerCategoryIds = view.categories.map((c) => c.ledgerCategory.id);
  const { byCategory } = ledgerBudget(budgets, ledgerCategoryIds, key);
  // The ring measures the ledger's own total; the tiles their categories' budgets.
  const budget = ledgerTotal(totals, budgets, shownLedgerId, ledgerCategoryIds, key).amount;
  const spent = spentByCategory(expenses);
  // An archived category, or one taken out of the ledger, shows only in periods where it has spending or a budget.
  // Subscriptions shows while it has subscriptions running, and in periods with spending or a budget.
  const tiles = view.categories.filter((c) => {
    const used = (spent.get(c.ledgerCategory.id) ?? 0) > 0 || (byCategory.get(c.ledgerCategory.id) ?? 0) > 0;
    if (isSubscriptions(c.category)) return used || running.has(c.ledgerCategory.id);
    return !(c.category.archived || c.ledgerCategory.archived) || used;
  });
  const nextKey = nextPeriodKey(ledgerPeriod, key);
  const showPrompt =
    isCurrent && budget === 0 && !promptHidden.has(shownLedgerId) && !isBudgetPromptHidden(shownLedgerId);
  const go = (to: PeriodKey) => {
    onPick({ ledgerId: shownLedgerId, key: to });
    window.scrollTo({ top: 0 });
  };

  return (
    <main className={styles.home}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <h1 className={styles.title}>
            <HapticButton
              wrapClassName={styles.switchWrap}
              className={styles.switch}
              aria-haspopup="dialog"
              aria-description="Change ledger"
              onClick={onSwitchLedger}
            >
              {view.ledger.name}
              <span className={styles.switchIcon}>
                <Icon name="chevron-down" size={16} strokeWidth={2.5} />
              </span>
            </HapticButton>
          </h1>
        </div>
        <div className={styles.arrows}>
          <HapticButton
            className={styles.arrow}
            aria-label={`Previous ${unit}`}
            disabled={key <= earliestKey}
            onClick={() => go(previousPeriodKey(ledgerPeriod, key))}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-left" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
          <HapticButton
            className={styles.arrow}
            aria-label={`Next ${unit}`}
            disabled={isCurrent}
            onClick={() => go(nextKey)}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-right" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
        </div>
        <div className={styles.periodRow}>
          <HapticButton
            wrapClassName={styles.monthWrap}
            className={styles.month}
            aria-haspopup="dialog"
            aria-description={`Choose ${unit}`}
            onClick={() => setChoosingPeriod(true)}
          >
            {period.label}
            <Icon name="chevron-down" size={14} strokeWidth={2.5} />
          </HapticButton>
          {isCurrent && !showPrompt && (
            <HapticButton className={styles.setBudget} onClick={onSetBudget}>
              <Icon name="pencil" size={15} />Edit budget
            </HapticButton>
          )}
        </div>
      </header>

      <Sheet open={choosingPeriod} onClose={() => setChoosingPeriod(false)} labelledBy={PERIOD_PICKER_TITLE_ID}>
        {choosingPeriod && (
          <PeriodPicker
            period={ledgerPeriod}
            selectedKey={key}
            currentKey={currentKey}
            earliestKey={earliestKey}
            onPick={(to) => {
              setChoosingPeriod(false);
              if (to !== key) go(to);
            }}
            onClose={() => setChoosingPeriod(false)}
          />
        )}
      </Sheet>

      {/* Only what's below the header is rebuilt for another ledger or period, at once: the header stays still. */}
      <Fragment key={`${shownLedgerId}/${key}`}>
        {budget > 0 && (
          <BudgetCard
            progress={progress(ledgerPeriod, key, budget, total, today)}
            periodName={period.label}
          />
        )}

        {showPrompt && (
          <NoBudgetCard
            spent={total}
            count={count}
            onSetBudget={onSetBudget}
            onNotNow={() => {
              hideBudgetPrompt(shownLedgerId);
              setPromptHidden((hidden) => new Set(hidden).add(shownLedgerId));
            }}
          />
        )}

        {budget === 0 && !showPrompt && (
          <section className={styles.hero} aria-label={`Spent in ${period.label}`}>
            <p className={styles.heroLabel}>Spent in {spentIn}</p>
            <p className={styles.heroAmount}>{formatPence(total)}</p>
            <div className={styles.spendingFoot}>
              <p className={styles.heroNote}>{count === 1 ? '1 expense' : `${count} expenses`}</p>
            </div>
          </section>
        )}

        <div className={styles.categoryHead}>
          <h2 className={styles.categoryTitle}>Categories</h2>
          {tiles.length > 1 && (
            <HapticButton className={styles.setBudget} onClick={() => {
              setEditingLedger(editingLedger === shownLedgerId ? null : shownLedgerId);
              setReorderError(null);
            }}>
              {editingLedger !== shownLedgerId && <Icon name="pencil" size={15} />}
              {editingLedger === shownLedgerId ? 'Done' : 'Edit layout'}
            </HapticButton>
          )}
        </div>
        {reorderError && <p className={styles.error} role="alert">{reorderError}</p>}
        <CategoryTiles
          key={shownLedgerId}
          categories={tiles}
          editing={editingLedger === shownLedgerId}
          onReorder={async (ids) => {
            setReorderError(null);
            // Keep categories absent in this period in their own slots too.
            const visible = new Set(ids);
            let index = 0;
            const order = view.categories.map((c) => visible.has(c.ledgerCategory.id) ? ids[index++]! : c.ledgerCategory.id);
            try {
              await reorderLedgerCategories(db, order, new Date());
            } catch (error) {
              setReorderError('Could not save the order. Please try again.');
              throw error;
            }
          }}
          budgets={byCategory}
          spent={spent}
          onOpen={(ledgerCategoryId) => onOpenCategory(ledgerCategoryId, key)}
        />

        {expenses.length === 0 && (
          <section className={styles.empty}>
            <p className={styles.emptyTitle}>
              {isCurrent ? `No expenses yet ${period.relative}` : `No expenses in ${period.label}`}
            </p>
            {isCurrent && <p className={styles.emptyHint}>Tap + to add your first one.</p>}
          </section>
        )}

      </Fragment>
    </main>
  );
}
