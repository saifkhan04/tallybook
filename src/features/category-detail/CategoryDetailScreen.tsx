import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useState } from 'react';
import { listLedgerBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { firstCategoryExpenseDate, listCategoryExpenses } from '../../data/expenses.ts';
import { getLedgerCategory } from '../../data/ledgers.ts';
import {
  budgetInForce,
  nextPeriodKey,
  periodKey,
  previousPeriodKey,
  progress,
  type PeriodKey,
} from '../../domain/budget.ts';
import { monthBars, monthsEnding, monthsOfYear } from '../../domain/categoryStats.ts';
import { categoryBreakdown, type BreakdownMode, type BreakdownShare } from '../../domain/categoryBreakdown.ts';
import { formatDay, formatShortDay, monthOf, type IsoDate } from '../../domain/dates.ts';
import { describeExpense, groupByDay } from '../../domain/expense.ts';
import { isSubscriptions, type Expense, type Id } from '../../domain/model.ts';
import { formatPence, formatPounds, sumPence } from '../../domain/money.ts';
import { periodOfKey } from '../../domain/period.ts';
import { describeDay, dueDates, recurringStatus } from '../../domain/recurring.ts';
import { BarChart, ChartLegend } from '../../ui/BarChart.tsx';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { ExpenseList } from '../../ui/ExpenseList.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './CategoryDetailScreen.module.css';

export interface CategoryDetailScreenProps {
  ledgerCategoryId: Id;
  /** The month (or year) to show, or null for the current one. */
  period: PeriodKey | null;
  today: IsoDate;
  /** The Back button's label, or null for the ledger's name. */
  backLabel: string | null;
  onBack: () => void;
  onChangePeriod: (period: PeriodKey) => void;
  onEditExpense: (expense: Expense, ledgerId: Id) => void;
  onDeleteExpense: (expense: Expense) => void;
  /** Opens Transactions filtered to this ledger, period and category. */
  onSeeAll: (ledgerId: Id, period: PeriodKey, categoryId: Id) => void;
  breakdownMode: BreakdownMode;
  onBreakdownMode: (mode: BreakdownMode) => void;
  /** On the Subscriptions page: adds a subscription to this ledger. */
  onAddSubscription: (ledgerId: Id) => void;
  /** On the Subscriptions page: opens one of its subscriptions. */
  onOpenPayment: (recurringId: Id) => void;
}

/** How many of the period's expenses the page lists; Transactions has the rest. */
const LATEST_COUNT = 5;

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_KEY = /^\d{4}$/;

/**
 * One category over a month (or a year, for a yearly ledger): spending
 * against its budget, the split by subcategory, a month-by-month chart, and
 * every expense in the period.
 */
export function CategoryDetailScreen({
  ledgerCategoryId,
  period,
  today,
  backLabel,
  onBack,
  onChangePeriod,
  onEditExpense,
  onDeleteExpense,
  onSeeAll,
  breakdownMode,
  onBreakdownMode,
  onAddSubscription,
  onOpenPayment,
}: CategoryDetailScreenProps) {
  const db = getDatabase();
  const [picked, setPicked] = useState<{ context: string; id: string } | null>(null);
  // Everything comes from one query, so changing month swaps it all at once.
  const data = useLiveQuery(async () => {
    const detail = await getLedgerCategory(db, ledgerCategoryId);
    if (!detail) return null;
    const ledgerPeriod = detail.ledger.period;
    const currentKey = periodKey(ledgerPeriod, today);
    const valid = period !== null && (ledgerPeriod === 'month' ? MONTH_KEY : YEAR_KEY).test(period);
    const key = valid && period <= currentKey ? period : currentKey;
    const months = ledgerPeriod === 'month' ? monthsEnding(key, 6) : monthsOfYear(key);
    // From the start of the chart (and last year, for a yearly ledger) to the end of the period.
    const first = ledgerPeriod === 'month' ? `${months[0]}-01` : `${previousPeriodKey('year', key)}-01-01`;
    const last = periodOfKey(ledgerPeriod, key).last;
    const [expenses, budgets, recurring, firstDate, allSubcategories] = await Promise.all([
      listCategoryExpenses(db, ledgerCategoryId, first, last),
      listLedgerBudgets(db, detail.ledger.id),
      db.recurring.toArray(),
      firstCategoryExpenseDate(db, ledgerCategoryId),
      db.subcategories.where('categoryId').equals(detail.category.id).toArray(),
    ]);
    const ownBudgets = budgets.filter((b) => b.ledgerCategoryId === ledgerCategoryId);
    const starts = [currentKey, ...ownBudgets.map((b) => b.startsFrom)];
    if (firstDate) starts.push(periodKey(ledgerPeriod, firstDate));
    const earliestKey = starts.reduce((min, k) => (k < min ? k : min));
    return { detail, key, currentKey, earliestKey, months, expenses, budgets: ownBudgets, recurring, allSubcategories };
  }, [db, ledgerCategoryId, period, today]);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <main className={styles.screen}>
        <BackButton label={backLabel ?? 'Home'} onBack={onBack} />
        <p className={styles.missing}>This category no longer exists.</p>
      </main>
    );
  }

  const { detail, key, currentKey, earliestKey, months, expenses, budgets, recurring, allSubcategories } = data;
  const { ledger, category } = detail;
  const ledgerPeriod = ledger.period;
  const unit = ledgerPeriod === 'month' ? 'month' : 'year';
  const isCurrent = key === currentKey;
  const range = periodOfKey(ledgerPeriod, key);
  const inPeriod = expenses.filter((e) => e.date >= range.first && e.date <= range.last);
  const previousKey = previousPeriodKey(ledgerPeriod, key);
  const previousRange = periodOfKey(ledgerPeriod, previousKey);
  const spentBefore = sumPence(
    expenses.filter((e) => e.date >= previousRange.first && e.date <= previousRange.last).map((e) => e.amount),
  );
  const spent = sumPence(inPeriod.map((e) => e.amount));
  const budget = budgetInForce(budgets, ledgerCategoryId, key);
  const state = budget > 0 ? progress(ledgerPeriod, key, budget, spent, today) : null;
  const forSubscriptions = isSubscriptions(category);
  // Subscriptions holds only subscriptions, so its breakdown is always by each one.
  const mode: BreakdownMode = forSubscriptions ? 'items' : breakdownMode;
  const split = categoryBreakdown(inPeriod, allSubcategories, recurring)[mode];
  const context = `${ledgerCategoryId}/${key}/${mode}`;
  const pickedShare = picked?.context === context ? split.find((share) => share.id === picked.id) : undefined;
  const shownExpenses = pickedShare ? inPeriod.filter((e) => pickedShare.expenseIds.includes(e.id)) : inPeriod;
  const bars = monthBars(
    expenses.filter((e) => e.date >= `${months[0]}-01`),
    months,
    ledgerPeriod === 'month'
      ? { budgetFor: (month) => budgetInForce(budgets, ledgerCategoryId, month) }
      : { initials: true },
  );
  const recurringById = new Map(recurring.map((r) => [r.id, r]));
  // The built-in Subscriptions page also lists its subscriptions, paid or due.
  const subscriptions = forSubscriptions
    ? recurring
        .filter((r) => r.deletedAt === null && r.ledgerCategoryId === ledgerCategoryId && recurringStatus(r, today) !== 'ended')
        .map((r) => {
          const paidHere = inPeriod.filter((e) => e.recurringId === r.id).map((e) => e.date).sort().at(-1);
          const due = isCurrent && !r.paused ? dueDates(r, range.last).filter((d) => d > today) : [];
          return { recurring: r, paidOn: paidHere ?? null, dueOn: due[0] ?? null, stillToCome: due.length * r.amount };
        })
        .sort((a, b) => a.recurring.name.localeCompare(b.recurring.name))
    : [];
  const stillToCome = sumPence(subscriptions.map((s) => s.stillToCome));
  const periodName = ledgerPeriod === 'month' ? range.label.split(' ')[0] : range.label;

  return (
    <main key={ledgerCategoryId} className={styles.screen} style={categoryStyle(category.colour)}>
      <BackButton label={backLabel ?? ledger.name} onBack={onBack} />

      <header className={styles.header}>
        <div className={styles.titles}>
          <div className={styles.titleRow}>
            <CategoryIcon icon={category.icon} colour={category.colour} />
            <h1 className={styles.title}>{category.name}</h1>
          </div>
          <p className={styles.period}>{range.label}</p>
        </div>
        <div className={styles.arrows}>
          <HapticButton
            className={styles.arrow}
            aria-label={`Previous ${unit}`}
            disabled={key <= earliestKey}
            onClick={() => onChangePeriod(previousKey)}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-left" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
          <HapticButton
            className={styles.arrow}
            aria-label={`Next ${unit}`}
            disabled={isCurrent}
            onClick={() => onChangePeriod(nextPeriodKey(ledgerPeriod, key))}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-right" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
        </div>
      </header>

      {/* Only what's below the header is rebuilt for another period, at once: the header stays still. */}
      <Fragment key={key}>
        <section className={styles.card} aria-label={`Spent in ${range.label}`}>
          <div className={styles.summaryTop}>
            <p className={styles.label}>
              {forSubscriptions
                ? isCurrent ? `Paid this ${unit}` : `Paid in ${periodName}`
                : isCurrent ? `Spent this ${unit}` : `Spent in ${periodName}`}
            </p>
            {state && (
              <span className={`${styles.pill} ${state.left < 0 ? styles.pillOver : styles.pillLeft}`}>
                <Icon name={state.left < 0 ? 'alert' : 'check'} size={13} strokeWidth={2.75} />
                {state.left < 0 ? `${formatPence(-state.left)} over` : `${formatPence(state.left)} left`}
              </span>
            )}
          </div>
          <p className={styles.amount}>{formatPence(spent)}</p>
          {state && (
            <div
              className={styles.bar}
              role="img"
              aria-label={`${Math.round(state.spentShare * 100)}% of the ${formatPence(budget)} budget spent${
                isCurrent ? `, ${Math.round(state.elapsedShare * 100)}% of the ${unit} gone` : ''
              }`}
            >
              <div className={styles.track}>
                <div
                  className={`${styles.fill} ${state.left < 0 ? styles.fillOver : ''}`}
                  style={{ width: `${Math.min(state.spentShare, 1) * 100}%` }}
                />
              </div>
              {isCurrent && <div className={styles.marker} style={{ left: `${state.elapsedShare * 100}%` }} />}
            </div>
          )}
          <p className={styles.summaryFoot}>
            <span>{budget > 0 ? `Budget ${formatPence(budget)}` : 'No budget'}</span>
            <span>
              {forSubscriptions && isCurrent
                ? `Still to come ${formatPence(stillToCome)}`
                : `${ledgerPeriod === 'month' ? 'Last month' : 'Last year'} ${formatPence(spentBefore)}`}
            </span>
          </p>
        </section>

        {forSubscriptions && (
          <section className={styles.section} aria-labelledby="your-subscriptions">
            <div className={styles.sectionHead}>
              <h2 id="your-subscriptions" className={styles.sectionTitle}>Your subscriptions</h2>
              <HapticButton className={styles.seeAll} aria-label="Add subscription" onClick={() => onAddSubscription(ledger.id)}>
                <Icon name="plus" size={16} strokeWidth={2.5} />
                Add
              </HapticButton>
            </div>
            <div className={styles.card}>
              {subscriptions.length === 0 ? (
                <p className={styles.nothing}>No subscriptions running. Tap Add to set one up.</p>
              ) : (
                <ul className={styles.splitList}>
                  {subscriptions.map(({ recurring: r, paidOn, dueOn }) => (
                    <li key={r.id}>
                      <HapticButton className={`${styles.splitRow} ${r.paused ? styles.pausedRow : ''}`} onClick={() => onOpenPayment(r.id)}>
                        <span className={styles.splitText}>
                          <span className={styles.splitName}>{r.name}</span>
                          <span className={styles.splitCount}>
                            {[r.note, r.paused ? 'Paused' : capitalise(describeDay(r.every, r.startDate))].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className={styles.splitAmounts}>
                          <span className={styles.splitAmount}>{formatPence(r.amount)}</span>
                          <span className={`${styles.splitCount} ${paidOn ? styles.paidState : ''}`}>
                            {r.paused ? 'Paused' : paidOn ? `Paid ${formatShortDay(paidOn, today)}` : dueOn ? `Due ${formatShortDay(dueOn, today)}` : ''}
                          </span>
                        </span>
                        <Icon name="chevron-right" size={16} strokeWidth={2.5} />
                      </HapticButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className={styles.hint}>Only subscriptions go here. Tap one to edit, pause or end it.</p>
          </section>
        )}

        <section className={styles.section} aria-labelledby="breakdown">
          <div className={styles.sectionHead}>
            <h2 id="breakdown" className={styles.sectionTitle}>Breakdown</h2>
            {!forSubscriptions && <div role="radiogroup" aria-label="Breakdown by" className={styles.modes}>
              {(['items', 'type'] as const).map((mode) => (
                <HapticButton key={mode} role="radio" aria-checked={breakdownMode === mode}
                  className={`${styles.mode} ${breakdownMode === mode ? styles.modeOn : ''}`}
                  onClick={() => { setPicked(null); onBreakdownMode(mode); }}>
                  {mode === 'items' ? 'Items' : 'Type'}
                </HapticButton>
              ))}
            </div>}
          </div>
          <div className={styles.card}>
            {split.length === 0 ? <p className={styles.nothing}>Nothing spent in {range.label}.</p> : <>
              <div className={styles.split} role="img" aria-label={`Split of ${formatPence(spent)} by ${mode}, listed below`}>
                {split.map((share, index) => (
                  <span key={share.id} style={{ flexGrow: share.spent, background: shareColour(share, index) }} />
                ))}
              </div>
              <ul className={styles.splitList}>
                {split.map((share, index) => (
                  <li key={share.id}>
                    <HapticButton className={styles.splitRow} aria-pressed={pickedShare?.id === share.id}
                      onClick={() => setPicked(pickedShare?.id === share.id ? null : { context, id: share.id })}>
                      {/* A solid square in the row's own colour, matching its slice of the bar above. */}
                      <span className={styles.shareSquare} style={{ background: shareColour(share, index) }}>
                        {(share.kind === 'bill' || share.kind === 'subscription') && (
                          <Icon name={share.kind === 'bill' ? 'receipt' : 'repeat'} size={14} strokeWidth={2.5} />
                        )}
                      </span>
                      <span className={styles.splitText}>
                        <span className={styles.splitName}>{share.name}</span>
                        <span className={styles.splitCount}>{share.detail}</span>
                      </span>
                      <span className={styles.splitAmounts}>
                        <span className={styles.splitAmount}>{formatPence(share.spent)}</span>
                        <span className={styles.splitCount}>{share.percent}%</span>
                      </span>
                    </HapticButton>
                  </li>
                ))}
              </ul>
            </>}
          </div>
          <p className={styles.hint}>{forSubscriptions
            ? 'Each subscription, biggest first. Tap one to see its payments below.'
            : mode === 'items'
              ? 'Subcategories and each bill or subscription, biggest first. Tap one to see its expenses below.'
              : 'Bills and subscriptions are what their payments added this period; everything else is Other spending.'}</p>
        </section>

        <section className={styles.section} aria-labelledby="by-month">
          <h2 id="by-month" className={styles.sectionTitle}>
            {ledgerPeriod === 'month' ? 'Last 6 months' : `By month, ${key}`}
          </h2>
          <div className={styles.card}>
            <MonthChart bars={bars} shownMonth={ledgerPeriod === 'month' ? key : monthOf(today)} today={today} />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="expenses">
          <div className={styles.sectionHead}>
            <h2 id="expenses" className={styles.sectionTitle}>{pickedShare ? pickedShare.name : 'Recent'}</h2>
            {pickedShare && <HapticButton className={styles.seeAll} onClick={() => setPicked(null)}>All spending</HapticButton>}
            {!pickedShare && inPeriod.length > LATEST_COUNT && (
              <HapticButton
                wrapClassName={styles.seeAllWrap}
                className={styles.seeAll}
                aria-label={`See all ${inPeriod.length} in Transactions`}
                onClick={() => onSeeAll(ledger.id, key, category.id)}
              >
                See all
                <Icon name="chevron-right" size={16} strokeWidth={2.5} />
              </HapticButton>
            )}
          </div>
          {shownExpenses.length === 0 ? (
            <p className={`${styles.card} ${styles.nothing}`}>No expenses in {range.label}.</p>
          ) : (
            <ExpenseList
              sections={groupByDay(pickedShare ? shownExpenses : shownExpenses.slice(0, LATEST_COUNT)).map((day) => ({
                key: day.date,
                title: formatDay(day.date, today),
                // The whole day's total, even when only some of its expenses are listed.
                total: formatPence(sumPence(shownExpenses.filter((e) => e.date === day.date).map((e) => e.amount))),
                rows: day.items.map((expense) => ({
                  id: expense.id,
                  ...describeExpense(expense, {
                    category: category.name,
                    subcategory: allSubcategories.find((s) => s.id === expense.subcategoryId)?.name ?? null,
                    payment: expense.recurringId === null ? null : (recurringById.get(expense.recurringId)?.name ?? null),
                    repeats: expense.recurringId === null ? null : (recurringById.get(expense.recurringId)?.every ?? 'month'),
                    withoutCategory: true,
                  }),
                  amount: formatPence(expense.amount),
                  icon: category.icon,
                  colour: category.colour,
                  repeats: expense.recurringId !== null,
                })),
              }))}
              onOpen={(id) => {
                const expense = inPeriod.find((e) => e.id === id);
                if (expense) onEditExpense(expense, ledger.id);
              }}
              onDelete={(id) => {
                const expense = inPeriod.find((e) => e.id === id);
                if (expense) onDeleteExpense(expense);
              }}
            />
          )}

        </section>
      </Fragment>
    </main>
  );
}

/** Payment types keep their own colours; other items use shades of the category. */
function shareColour(share: BreakdownShare, index: number): string {
  if (share.kind === 'bill') return 'var(--accent)';
  if (share.kind === 'subscription') return 'var(--cat-violet-ink)';
  if (share.kind === 'none') return 'var(--text-2)';
  return `color-mix(in srgb, var(--ink) ${Math.max(100 - index * 16, 30)}%, var(--card))`;
}

function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <HapticButton wrapClassName={styles.backWrap} className={styles.back} onClick={onBack}>
      <Icon name="chevron-left" size={20} strokeWidth={2.5} />
      {label}
    </HapticButton>
  );
}

interface MonthChartProps {
  bars: ReturnType<typeof monthBars>;
  /** The month drawn in full colour. */
  shownMonth: string;
  today: IsoDate;
}

/** Spending per month as bars, with each month's budget as a dashed mark when there is one. */
function MonthChart({ bars, shownMonth, today }: MonthChartProps) {
  const isOver = (b: (typeof bars)[number]) => b.budget !== null && b.budget > 0 && b.spent > b.budget;
  const over = bars.filter(isOver).map((b) => b.label);
  const description =
    bars.map((b) => `${b.label} ${formatPence(b.spent)}${b.budget ? ` of ${formatPence(b.budget)}` : ''}`).join(', ') +
    (over.length > 0 ? `. Over budget in ${over.join(', ')}.` : '.');
  const showValues = bars.length <= 6;

  return (
    <BarChart
      description={`Spending by month: ${description}`}
      bars={bars.map((bar) => ({
        key: bar.month,
        label: bar.label,
        value: bar.spent,
        budget: bar.budget,
        highlight: bar.month === shownMonth,
        over: isOver(bar),
        future: bar.month > monthOf(today),
        ...(showValues ? { valueLabel: bar.spent > 0 ? formatPounds(Math.round(bar.spent / 100) * 100) : '' } : {}),
      }))}
      legend={
        bars.some((b) => b.budget !== null && b.budget > 0) && (
          <ChartLegend items={[{ mark: 'budget', label: 'Budget that month' }]} />
        )
      }
    />
  );
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
