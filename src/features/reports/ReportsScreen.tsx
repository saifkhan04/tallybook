import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { listAllTotals, listBudgets } from '../../data/budgets.ts';
import { getDatabase } from '../../data/db.ts';
import { firstExpenseDateAnywhere, listTransactions } from '../../data/expenses.ts';
import { listLedgers } from '../../data/ledgers.ts';
import { live } from '../../data/rows.ts';
import { ledgerTotal, progress, type Budget, type LedgerBudget, type Pace } from '../../domain/budget.ts';
import { formatMonth, monthOf, type IsoDate } from '../../domain/dates.ts';
import type { Category, Expense, Id, Ledger, LedgerCategory } from '../../domain/model.ts';
import { formatPence, formatPounds, sumPence, type Pence } from '../../domain/money.ts';
import {
  budgetStanding,
  categoryRows,
  monthlyYear,
  monthsSoFar,
  shortMonthName,
  spentByMonth,
  yearlyYear,
  type BudgetStanding,
} from '../../domain/reports.ts';
import { BarChart, ChartLegend, type ChartLegendItem } from '../../ui/BarChart.tsx';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { MenuChip } from '../../ui/MenuChip.tsx';
import { RunningTotalChart } from '../../ui/RunningTotalChart.tsx';
import styles from './ReportsScreen.module.css';

/** What Reports shows: one ledger, or all of them when `ledgerId` is null, for a calendar year. */
export interface ReportsChoice {
  ledgerId: Id | null;
  year: string;
}

export interface ReportsScreenProps {
  today: IsoDate;
  /** The ledger shown on home: Reports starts on it. */
  homeLedgerId: Id;
  /** The choice made so far, or null to start from home's ledger and this year. */
  choice: ReportsChoice | null;
  onChoose: (choice: ReportsChoice) => void;
  /** Opens a category's detail for a month (`YYYY-MM`) or, in a yearly ledger, a year. */
  onOpenCategory: (ledgerCategoryId: Id, period: string) => void;
}

/** The data each view needs, loaded in one go. */
interface ReportData {
  ledger: Ledger | null;
  ledgers: Ledger[];
  ledgerCategories: LedgerCategory[];
  categoryById: Map<Id, Category>;
  budgets: Budget[];
  totals: LedgerBudget[];
  expenses: Expense[];
  year: string;
  today: IsoDate;
  onOpenCategory: (ledgerCategoryId: Id, period: string) => void;
}

const YEAR_KEY = /^\d{4}$/;
const ledgerInk = (ledger: Ledger) => `var(--cat-${ledger.colour}-ink)`;
const fullMonthName = (month: string) => formatMonth(month).split(' ')[0]!;
const initial = (month: string) => fullMonthName(month).slice(0, 1);

/** A year of spending: one ledger against its budget, or every ledger side by side. */
export function ReportsScreen({ today, homeLedgerId, choice, onChoose, onOpenCategory }: ReportsScreenProps) {
  const db = getDatabase();
  const thisYear = today.slice(0, 4);
  // Everything comes from one query, so changing ledger or year swaps the screen in one step.
  const data = useLiveQuery(async () => {
    const [ledgers, ledgerCategories, categories, budgets, totals, firstDate] = await Promise.all([
      // Archived ledgers too: their history stays in Reports.
      listLedgers(db, { includeArchived: true }),
      db.ledgerCategories.toArray(),
      db.categories.toArray(),
      listBudgets(db),
      listAllTotals(db),
      firstExpenseDateAnywhere(db),
    ]);
    const home = ledgers.find((l) => l.id === homeLedgerId) ?? ledgers.find((l) => !l.archived) ?? null;
    const chosenLedger = choice?.ledgerId === null ? null : (ledgers.find((l) => l.id === choice?.ledgerId) ?? home);
    const earliestYear = firstDate && firstDate.slice(0, 4) < thisYear ? firstDate.slice(0, 4) : thisYear;
    const wanted = choice?.year ?? thisYear;
    const year = YEAR_KEY.test(wanted) && wanted <= thisYear && wanted >= earliestYear ? wanted : thisYear;
    const expenses = await listTransactions(db, {
      first: `${year}-01-01`,
      last: `${year}-12-31`,
      ledgerId: chosenLedger?.id ?? null,
      categoryId: null,
    });
    return { ledgers, ledgerCategories, categories, budgets, totals, earliestYear, year, ledger: chosenLedger, expenses };
  }, [db, homeLedgerId, choice, thisYear]);
  if (!data) return null;

  const { ledgers, ledgerCategories, categories, budgets, totals, earliestYear, year, ledger, expenses } = data;
  const choose = (change: Partial<ReportsChoice>) => {
    window.scrollTo({ top: 0 });
    onChoose({ ledgerId: ledger?.id ?? null, year, ...change });
  };
  const view: ReportData = {
    ledger,
    ledgers,
    ledgerCategories: ledgerCategories.filter(live).sort((a, b) => a.sortOrder - b.sortOrder),
    categoryById: new Map(categories.map((c) => [c.id, c])),
    budgets,
    totals,
    expenses,
    year,
    today,
    onOpenCategory,
  };

  return (
    <main
      className={styles.screen}
      style={ledger ? categoryStyle(ledger.colour) : undefined}
    >
      <h1 className={styles.title}>Reports</h1>
      <div className={styles.controls}>
        <MenuChip
          label="Ledger"
          value={ledger?.id ?? ''}
          shown={ledger?.name ?? 'All ledgers'}
          options={[
            ...ledgers.map((l) => ({ value: l.id, label: l.name, ...(l.archived ? { group: 'Archived' } : {}) })),
            { value: '', label: 'All ledgers' },
          ]}
          onChange={(value) => choose({ ledgerId: value === '' ? null : value })}
        />
        <div className={styles.years}>
          <HapticButton
            className={styles.arrow}
            aria-label="Previous year"
            disabled={year <= earliestYear}
            onClick={() => choose({ year: String(Number(year) - 1) })}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-left" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
          <span className={styles.year}>{year}</span>
          <HapticButton
            className={styles.arrow}
            aria-label="Next year"
            disabled={year >= thisYear}
            onClick={() => choose({ year: String(Number(year) + 1) })}
          >
            <span className={styles.arrowFace}>
              <Icon name="chevron-right" size={18} strokeWidth={2.25} />
            </span>
          </HapticButton>
        </div>
      </div>

      {/* Only the report is rebuilt for another ledger or year, at once: the title and controls stay still. */}
      <Fragment key={`${ledger?.id ?? 'all'}/${year}`}>
        {ledger === null ? (
          <AllLedgers data={view} onChooseLedger={(id) => choose({ ledgerId: id })} />
        ) : ledger.period === 'month' ? (
          <MonthlyLedger data={view} ledger={ledger} />
        ) : (
          <YearlyLedger data={view} ledger={ledger} />
        )}
      </Fragment>
    </main>
  );
}

/** Archived categories show only in years where they have spending or a budget. */
function withoutIdle<T extends { ledgerCategoryId: Id; spent: Pence; budget: Pence }>(
  rows: T[],
  cats: ReturnType<typeof ledgerCategoriesOf>,
): T[] {
  const archived = new Set(cats.filter((c) => c.category.archived || c.lc.archived).map((c) => c.lc.id));
  return rows.filter((r) => !archived.has(r.ledgerCategoryId) || r.spent > 0 || r.budget > 0);
}

/** The ledger's categories in its own order, with their category, leaving out removed ones. */
function ledgerCategoriesOf(data: ReportData, ledger: Ledger) {
  return data.ledgerCategories.flatMap((lc) => {
    const category = data.categoryById.get(lc.categoryId);
    return lc.ledgerId === ledger.id && category && live(category) ? [{ lc, category }] : [];
  });
}

/** The months so far as "Jan–Nov" (or "Jan" alone). */
function monthsRange(year: string, today: IsoDate): string {
  const months = monthsSoFar(year, today);
  if (months.length === 0) return '';
  const first = shortMonthName(months[0]!);
  return months.length === 1 ? first : `${first}–${shortMonthName(months.at(-1)!)}`;
}

/** The month a category opens on from a monthly ledger's report: this month, or December of a past year. */
const latestMonth = (year: string, today: IsoDate) => (year === today.slice(0, 4) ? monthOf(today) : `${year}-12`);

function MonthlyLedger({ data, ledger }: { data: ReportData; ledger: Ledger }) {
  const { year, today } = data;
  const isThisYear = year === today.slice(0, 4);
  const cats = ledgerCategoriesOf(data, ledger);
  const ids = cats.map((c) => c.lc.id);
  const report = monthlyYear(data.expenses, (month) => ledgerTotal(data.totals, data.budgets, ledger.id, ids, month).amount, year, today, formatPounds);
  const soFar = monthsSoFar(year, today).length;
  const rows = withoutIdle(categoryRows(data.expenses, data.budgets, ids, year), cats);
  const biggest = Math.max(1, ...rows.map((r) => r.spent));
  const hasBudget = report.budgetSoFar > 0;
  const current = monthOf(today);
  const legend: ChartLegendItem[] = [];
  if (report.budgetSteps) legend.push({ mark: 'budget', label: `Budget (${report.budgetSteps})` });
  if (report.overMonths.length > 0)
    legend.push({ mark: 'swatch', colour: 'var(--danger)', label: `Over budget: ${report.overMonths.join(', ')}` });

  return (
    <>
      <section className={styles.card} aria-label="The year so far">
        <div className={styles.cardTop}>
          <p className={styles.label}>{isThisYear ? `Spent in ${year} so far` : `Spent in ${year}`}</p>
          {hasBudget && (
            <Pill tone={report.under < 0 ? 'over' : 'on-track'}>
              {report.under < 0 ? `${formatPence(-report.under)} over` : `${formatPence(report.under)} under`}
            </Pill>
          )}
        </div>
        <p className={styles.amount}>{formatPence(report.spent)}</p>
        <div className={styles.stats}>
          <div className={styles.stat}>
            <p className={styles.statLabel}>{isThisYear ? 'Budget so far' : 'Budget'}</p>
            <p className={styles.statValue}>{hasBudget ? formatPence(report.budgetSoFar) : 'None'}</p>
          </div>
          <div className={styles.stat}>
            <p className={styles.statLabel}>Average a month</p>
            <p className={styles.statValue}>{formatPence(report.averagePerMonth)}</p>
          </div>
        </div>
      </section>

      <Section title="Month by month">
        <BarChart
          height={150}
          description={`Spending by month in ${year}${hasBudget ? ' against the budget' : ''}: ${report.months
            .filter((m) => m.started)
            .map((m) => `${fullMonthName(m.month)} ${formatPence(m.spent)}`)
            .join(', ')}.${report.budgetSteps ? ` Budget ${report.budgetSteps}.` : ''}${
            report.overMonths.length > 0 ? ` Over budget in ${report.overMonths.join(', ')}.` : ''
          }`}
          bars={report.months.map((m) => ({
            key: m.month,
            label: initial(m.month),
            value: m.spent,
            budget: m.budget,
            highlight: isThisYear ? m.month === current : true,
            over: m.started && m.over,
            future: !m.started,
          }))}
          legend={legend.length > 0 && <ChartLegend items={legend} />}
        />
      </Section>

      <Section title="By category" note={monthsRange(year, today)}>
        <ul className={styles.list}>
          {rows.map((row) => {
            const { category } = cats.find((c) => c.lc.id === row.ledgerCategoryId)!;
            return (
              <li key={row.ledgerCategoryId}>
                <CategoryRowButton
                  category={category}
                  onOpen={() => data.onOpenCategory(row.ledgerCategoryId, latestMonth(year, today))}
                  end={formatPence(row.spent)}
                  fill={row.spent / biggest}
                  foot={[`${formatPence(soFar > 0 ? Math.round(row.spent / soFar) : 0)} a month`, `${row.percent}% of spending`]}
                />
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}

const PACE_LABEL: Record<Pace, string> = { 'on-track': 'On track', 'above-pace': 'Spending fast', over: 'Over budget' };

function YearlyLedger({ data, ledger }: { data: ReportData; ledger: Ledger }) {
  const { year, today } = data;
  const isThisYear = year === today.slice(0, 4);
  const cats = ledgerCategoriesOf(data, ledger);
  const ids = cats.map((c) => c.lc.id);
  const report = yearlyYear(data.expenses, (key) => ledgerTotal(data.totals, data.budgets, ledger.id, ids, key).amount, year, today);
  const state = report.budget > 0 ? progress('year', year, report.budget, report.spent, today) : null;
  const rows = withoutIdle(categoryRows(data.expenses, data.budgets, ids, year), cats);
  const current = monthOf(today);
  const biggestRow = Math.max(1, ...rows.map((r) => r.spent));
  const pace: Pace | null = state && (isThisYear ? state.pace : state.left < 0 ? 'over' : 'on-track');

  return (
    <>
      <section className={styles.card} aria-label="The year so far">
        <div className={styles.cardTop}>
          <p className={styles.label}>{state ? `Used of the ${year} budget` : `Spent in ${year}`}</p>
          {pace && (
            <Pill tone={pace}>{isThisYear || pace === 'over' ? PACE_LABEL[pace] : 'Under budget'}</Pill>
          )}
        </div>
        <p className={styles.amount}>{formatPence(report.spent)}</p>
        {state && (
          <>
            <div
              className={styles.bar}
              role="img"
              aria-label={`${Math.round(state.spentShare * 100)}% of the ${formatPence(report.budget)} yearly budget used${
                isThisYear ? `, ${Math.round(state.elapsedShare * 100)}% of the year gone` : ''
              }`}
            >
              <div className={styles.track}>
                <div
                  className={`${styles.fill} ${state.left < 0 ? styles.fillOver : ''}`}
                  style={{ width: `${Math.min(state.spentShare, 1) * 100}%` }}
                />
              </div>
              {isThisYear && <div className={styles.marker} style={{ left: `${state.elapsedShare * 100}%` }} />}
            </div>
            <p className={styles.cardFoot}>
              <span>of {formatPence(report.budget)}</span>
              <span>
                {state.left < 0 ? `${formatPence(-state.left)} over` : `${formatPence(state.left)} left for ${year}`}
              </span>
            </p>
          </>
        )}
      </section>

      <Section title="Running total">
        <RunningTotalChart
          totals={report.running}
          budget={report.budget}
          labels={report.months.map((m) => initial(m.month))}
          highlight={isThisYear ? report.running.length - 1 : null}
          description={`Running total for ${year}, ${formatPence(report.spent)} by ${
            report.running.length > 0 ? fullMonthName(report.months[report.running.length - 1]!.month) : 'now'
          }${report.budget > 0 ? ` against the ${formatPence(report.budget)} yearly budget` : ''}.`}
        />
        <ChartLegend
          items={[
            { mark: 'line', label: 'Spent so far' },
            ...(report.budget > 0
              ? [
                  { mark: 'budget' as const, label: `Budget ${formatPounds(report.budget)}` },
                  { mark: 'dots' as const, label: 'Even pace' },
                ]
              : []),
          ]}
        />
      </Section>

      <Section title="Month by month">
        <BarChart
          height={130}
          description={`${ledger.name} spending by month in ${year}: ${report.months
            .filter((m) => m.started)
            .map((m) => `${fullMonthName(m.month)} ${formatPence(m.spent)}`)
            .join(', ')}.`}
          bars={report.months.map((m) => ({
            key: m.month,
            label: initial(m.month),
            value: m.spent,
            highlight: isThisYear ? m.month === current : true,
            future: !m.started,
          }))}
        />
        <p className={styles.chartNote}>
          {report.biggest
            ? `Biggest month: ${fullMonthName(report.biggest.month)}, ${formatPence(report.biggest.spent)}.`
            : `Nothing spent in ${year}${isThisYear ? ' yet' : ''}.`}
        </p>
      </Section>

      <Section title="By category">
        <ul className={styles.list}>
          {rows.map((row) => {
            const { category } = cats.find((c) => c.lc.id === row.ledgerCategoryId)!;
            const over = row.budget > 0 && row.spent > row.budget;
            return (
              <li key={row.ledgerCategoryId}>
                <CategoryRowButton
                  category={category}
                  onOpen={() => data.onOpenCategory(row.ledgerCategoryId, year)}
                  end={
                    row.budget === 0
                      ? formatPence(row.spent)
                      : over
                        ? `${formatPence(row.spent - row.budget)} over`
                        : `${formatPence(row.budget - row.spent)} left`
                  }
                  over={over}
                  fill={row.budget > 0 ? row.spent / row.budget : row.spent / biggestRow}
                  foot={[
                    row.budget > 0
                      ? `${formatPence(row.spent)} of ${formatPence(row.budget)} ${isThisYear ? 'this year' : `in ${year}`}`
                      : 'No budget',
                  ]}
                />
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}

const TOP_CATEGORIES = 7;

function AllLedgers({ data, onChooseLedger }: { data: ReportData; onChooseLedger: (id: Id) => void }) {
  const { year, today, ledgers } = data;
  const isThisYear = year === today.slice(0, 4);
  const lcById = new Map(data.ledgerCategories.map((lc) => [lc.id, lc]));
  const ledgerById = new Map(ledgers.map((l) => [l.id, l]));
  const byLedger = new Map<Id, Expense[]>(ledgers.map((l) => [l.id, []]));
  for (const e of data.expenses) {
    const ledgerId = lcById.get(e.ledgerCategoryId)?.ledgerId;
    if (ledgerId !== undefined) byLedger.get(ledgerId)?.push(e);
  }
  // An archived ledger shows only in years where it has spending.
  const shownLedgers = ledgers.filter((l) => !l.archived || byLedger.get(l.id)!.length > 0);
  const totals = shownLedgers.map((ledger) => ({ ledger, spent: sumPence(byLedger.get(ledger.id)!.map((e) => e.amount)) }));
  const total = sumPence(totals.map((t) => t.spent));
  const percent = (amount: Pence) => (total > 0 ? Math.round((amount / total) * 100) : 0);
  const monthly = shownLedgers.map((ledger) => ({ ledger, byMonth: spentByMonth(byLedger.get(ledger.id)!, year) }));
  const started = new Set(monthsSoFar(year, today));
  const current = monthOf(today);
  const months = [...monthly[0]?.byMonth.keys() ?? []];

  // The biggest categories across ledgers, each tagged with its ledger.
  const spentByLc = new Map<Id, Pence>();
  for (const e of data.expenses) spentByLc.set(e.ledgerCategoryId, (spentByLc.get(e.ledgerCategoryId) ?? 0) + e.amount);
  const top = [...spentByLc.entries()]
    .flatMap(([id, spent]) => {
      const lc = lcById.get(id);
      const category = lc && data.categoryById.get(lc.categoryId);
      const ledger = lc && ledgerById.get(lc.ledgerId);
      return lc && category && ledger && spent > 0 ? [{ lc, category, ledger, spent }] : [];
    })
    .sort((a, b) => b.spent - a.spent)
    .slice(0, TOP_CATEGORIES);

  return (
    <>
      <BudgetOverview data={data} ledgers={shownLedgers} byLedger={byLedger} onChooseLedger={onChooseLedger} />

      <section className={styles.card} aria-label="The year so far">
        <p className={styles.label}>{isThisYear ? `Spent in ${year} so far, all ledgers` : `Spent in ${year}, all ledgers`}</p>
        <p className={styles.amount}>{formatPence(total)}</p>
        {total > 0 && (
          <div
            className={styles.shares}
            role="img"
            aria-label={totals.map((t) => `${t.ledger.name} ${percent(t.spent)}%`).join(', ')}
          >
            {totals
              .filter((t) => t.spent > 0)
              .map((t) => (
                <span key={t.ledger.id} style={{ flexGrow: t.spent, background: ledgerInk(t.ledger) } as CSSProperties} />
              ))}
          </div>
        )}
        <ul className={styles.ledgerRows}>
          {totals.map((t) => (
            <li key={t.ledger.id}>
              <HapticButton
                wrapClassName={styles.rowWrap}
                className={styles.ledgerRow}
                aria-label={`${t.ledger.name}, ${formatPence(t.spent)}, ${percent(t.spent)}%. Open`}
                onClick={() => onChooseLedger(t.ledger.id)}
              >
                <span className={styles.swatch} style={{ background: ledgerInk(t.ledger) }} />
                <span className={styles.ledgerName}>{t.ledger.name}</span>
                <span className={styles.ledgerShare}>{percent(t.spent)}%</span>
                <span className={styles.ledgerTotal}>{formatPence(t.spent)}</span>
                <Icon name="chevron-right" size={16} strokeWidth={2.5} className={styles.chevron} />
              </HapticButton>
            </li>
          ))}
        </ul>
      </section>

      <Section title="Month by month">
        <BarChart
          height={150}
          description={`Spending by month in ${year} across all ledgers: ${months
            .filter((m) => started.has(m))
            .map((m) => `${fullMonthName(m)} ${formatPence(sumPence(monthly.map((l) => l.byMonth.get(m) ?? 0)))}`)
            .join(', ')}.`}
          bars={months.map((m) => ({
            key: m,
            label: initial(m),
            value: sumPence(monthly.map((l) => l.byMonth.get(m) ?? 0)),
            segments: monthly.map((l) => ({ value: l.byMonth.get(m) ?? 0, colour: ledgerInk(l.ledger) })),
            highlight: isThisYear ? m === current : true,
            future: !started.has(m),
          }))}
          legend={
            <ChartLegend
              items={shownLedgers.map((l) => ({ mark: 'swatch' as const, colour: ledgerInk(l), label: l.name }))}
            />
          }
        />
      </Section>

      <Section title="Biggest categories">
        {top.length === 0 ? (
          <p className={styles.nothing}>Nothing spent in {year}{isThisYear ? ' yet' : ''}.</p>
        ) : (
          <ul className={styles.list}>
            {top.map(({ lc, category, ledger, spent }) => (
              <li key={lc.id}>
                <HapticButton
                  wrapClassName={styles.rowWrap}
                  className={styles.categoryRow}
                  onClick={() => data.onOpenCategory(lc.id, ledger.period === 'month' ? latestMonth(year, today) : year)}
                >
                  <CategoryIcon icon={category.icon} colour={category.colour} />
                  <span className={styles.rowText}>
                    <span className={styles.rowName}>{category.name}</span>
                    <span className={styles.rowLedger}>
                      <span className={styles.tag} style={{ background: ledgerInk(ledger) }} />
                      {ledger.name}
                    </span>
                  </span>
                  <span className={styles.rowEnd}>{formatPence(spent)}</span>
                  <Icon name="chevron-right" size={16} strokeWidth={2.5} className={styles.chevron} />
                </HapticButton>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = `reports-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.sectionHead}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        {note && <span className={styles.sectionNote}>{note}</span>}
      </div>
      <div className={styles.card}>{children}</div>
    </section>
  );
}

/** Whole pounds, for the overview's short lines. */
const whole = (amount: Pence) => formatPounds(Math.round(amount / 100) * 100);

const STANDING_LABEL: Record<Pace, string> = { 'on-track': 'On track', 'above-pace': 'Watch', over: 'Over' };

/**
 * Every ledger against its budget at once: on track, ahead of where it would
 * be by today (Watch), or over, with the categories past their own budgets.
 */
function BudgetOverview({
  data,
  ledgers,
  byLedger,
  onChooseLedger,
}: {
  data: ReportData;
  ledgers: readonly Ledger[];
  byLedger: ReadonlyMap<Id, Expense[]>;
  onChooseLedger: (id: Id) => void;
}) {
  const { year, today } = data;
  const isThisYear = year === today.slice(0, 4);
  const rows: { ledger: Ledger; standing: BudgetStanding }[] = [];
  const unbudgeted: Ledger[] = [];
  for (const ledger of ledgers) {
    const ids = data.ledgerCategories.filter((lc) => lc.ledgerId === ledger.id).map((lc) => lc.id);
    const standing = budgetStanding(
      ledger.period,
      byLedger.get(ledger.id) ?? [],
      (key) => ledgerTotal(data.totals, data.budgets, ledger.id, ids, key).amount,
      data.budgets,
      ids,
      year,
      today,
    );
    if (standing) rows.push({ ledger, standing });
    else if (!ledger.archived) unbudgeted.push(ledger);
  }
  if (rows.length === 0) return null;

  const counts = (['on-track', 'above-pace', 'over'] as const)
    .map((pace) => [pace, rows.filter((r) => r.standing.pace === pace).length] as const)
    .filter(([, n]) => n > 0)
    .map(([pace, n]) => `${n} ${pace === 'on-track' ? 'on track' : pace === 'above-pace' ? 'to watch' : 'over'}`);
  const categoryName = (lcId: Id) => {
    const lc = data.ledgerCategories.find((l) => l.id === lcId);
    return (lc && data.categoryById.get(lc.categoryId)?.name) ?? '';
  };

  return (
    <section className={styles.card} aria-label="Your budgets">
      <div className={styles.cardTop}>
        <p className={styles.label}>{isThisYear ? `Your budgets in ${year} so far` : `Your budgets in ${year}`}</p>
      </div>
      <p className={styles.goalSummary}>{counts.join(' · ')}</p>
      <ul className={styles.goalRows}>
        {rows.map(({ ledger, standing }) => {
          const share = standing.spent / standing.budget;
          const over = standing.pace === 'over';
          const overNames = standing.overCaps.map(categoryName).filter(Boolean);
          const soFar = ledger.period === 'month' && isThisYear ? ' so far' : '';
          return (
            <li key={ledger.id}>
              <HapticButton
                wrapClassName={styles.rowWrap}
                className={styles.goalRow}
                aria-label={`${ledger.name}, ${STANDING_LABEL[standing.pace]}, ${formatPence(standing.spent)} of ${formatPence(
                  standing.budget,
                )}${soFar}${overNames.length > 0 ? `, over budget: ${overNames.join(', ')}` : ''}. Open`}
                onClick={() => onChooseLedger(ledger.id)}
              >
                <span className={styles.goalTop}>
                  <span className={styles.swatch} style={{ background: ledgerInk(ledger) }} />
                  <span className={styles.ledgerName}>{ledger.name}</span>
                  <Pill tone={standing.pace}>{STANDING_LABEL[standing.pace]}</Pill>
                  <Icon name="chevron-right" size={16} strokeWidth={2.5} className={styles.chevron} />
                </span>
                <span className={styles.bar} aria-hidden="true">
                  <span className={styles.track}>
                    <span
                      className={`${styles.fill} ${over ? styles.fillOver : ''}`}
                      style={{ width: `${Math.min(share, 1) * 100}%`, background: over ? undefined : ledgerInk(ledger) }}
                    />
                  </span>
                  {isThisYear && (
                    <span className={styles.marker} style={{ left: `${(standing.expected / standing.budget) * 100}%` }} />
                  )}
                </span>
                <span className={styles.cardFoot}>
                  <span>
                    {whole(standing.spent)} of {whole(standing.budget)}
                    {soFar}
                  </span>
                  <span>{Math.round(share * 100)}%</span>
                </span>
                {standing.month && isThisYear && (
                  <span className={styles.goalMonth}>
                    This month: {whole(standing.month.spent)} of {whole(standing.month.budget)}
                  </span>
                )}
                {overNames.length > 0 && (
                  <span className={styles.goalOver}>
                    Over budget{standing.month ? (isThisYear ? ' this month' : ` in ${fullMonthName(standing.month.key)}`) : ''}:{' '}
                    {overNames.join(', ')}
                  </span>
                )}
              </HapticButton>
            </li>
          );
        })}
      </ul>
      {(isThisYear || unbudgeted.length > 0) && (
        <p className={styles.note}>
          <Icon name="alert" size={14} />
          {[
            isThisYear ? 'The line marks where spending would be by today.' : '',
            unbudgeted.length > 0 ? `No budget: ${unbudgeted.map((l) => l.name).join(', ')}.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
    </section>
  );
}

function Pill({ tone, children }: { tone: Pace; children: ReactNode }) {
  const className = tone === 'over' ? styles.pillOver : tone === 'above-pace' ? styles.pillFast : styles.pillGood;
  return (
    <span className={`${styles.pill} ${className}`}>
      <Icon name={tone === 'on-track' ? 'check' : 'alert'} size={13} strokeWidth={2.75} />
      {children}
    </span>
  );
}

interface CategoryRowButtonProps {
  category: Category;
  onOpen: () => void;
  /** The amount on the right. */
  end: string;
  over?: boolean;
  /** How full the bar is, 0 to 1 (more is drawn full). */
  fill: number;
  /** One or two notes under the bar, the second on the right. */
  foot: string[];
}

function CategoryRowButton({ category, onOpen, end, over = false, fill, foot }: CategoryRowButtonProps) {
  return (
    <HapticButton
      wrapClassName={styles.rowWrap}
      className={styles.categoryRow}
      style={categoryStyle(category.colour)}
      onClick={onOpen}
    >
      <CategoryIcon icon={category.icon} colour={category.colour} />
      <span className={styles.rowText}>
        <span className={styles.rowTop}>
          <span className={styles.rowName}>{category.name}</span>
          <span className={`${styles.rowEnd} ${over ? styles.overText : ''}`}>
            {over && <Icon name="alert" size={15} strokeWidth={2.5} />}
            {end}
          </span>
        </span>
        <span className={styles.rowTrack}>
          <span
            className={`${styles.rowFill} ${over ? styles.fillOver : ''}`}
            style={{ width: `${Math.min(Math.max(fill, 0), 1) * 100}%` }}
          />
        </span>
        <span className={styles.rowFoot}>
          {foot.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </span>
      </span>
      <Icon name="chevron-right" size={16} strokeWidth={2.5} className={styles.chevron} />
    </HapticButton>
  );
}
