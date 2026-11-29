import { addMissingStarterLedgers } from '../../src/data/starter.ts';
import { BACKUP_FORMAT, CURRENT_SCHEMA_VERSION, type Backup } from '../../src/domain/backup.ts';
import type { Budget, LedgerBudget } from '../../src/domain/budget.ts';
import { monthOf, type IsoDate } from '../../src/domain/dates.ts';
import { cleanNote } from '../../src/domain/expense.ts';
import {
  SUBSCRIPTIONS_CATEGORY,
  type Category,
  type Expense,
  type Id,
  type Ledger,
  type LedgerCategory,
  type Subcategory,
} from '../../src/domain/model.ts';
import { dueDates, recurringExpenseId, type Recurring, type RecurringEvery } from '../../src/domain/recurring.ts';
import { RENAMED_IN_V9 } from '../../src/domain/paymentsV9.ts';
import type { RecurringKind } from '../../src/domain/model.ts';
import { uuidV5 } from '../../src/domain/uuid.ts';
import type { BudgetInput, TotalInput } from './budgetsFile.ts';
import { renamed, sameName, type PaymentName } from './paymentNames.ts';
import { mapCategory, type Target, type TallyLedger } from './mapping.ts';
import type { CellValue, SheetRow } from './xlsx.ts';

/** Namespace for the IDs of imported rows, so converting the same export twice gives the same IDs. */
const BUDGET_NAMESPACE = '4f1c7e2a-9b3d-4c8e-a6f5-1d2e3b4c5a69';
const importedId = (kind: string, sourceId: string) => uuidV5(`${kind}/${sourceId}`, BUDGET_NAMESPACE);

export interface LedgerTotal {
  ledger: TallyLedger;
  expenses: number;
  total: number;
}

export interface SeriesReport {
  name: string;
  kind: 'bill' | 'subscription';
  amount: number;
  every: RecurringEvery;
  startDate: IsoDate;
  endDate: IsoDate | null;
  payments: number;
  /** Months with no payment in Budget, kept empty so the catch-up doesn't add them. */
  missedMonths: IsoDate[];
}

/** A ledger's budget total from one month or year. */
export interface BudgetTotal {
  ledger: string;
  startsFrom: string;
  /** What its category budgets add up to, in pence. */
  total: number;
  /** The ledger's own total, when the budgets file gives one. */
  own?: number;
}

export interface ConversionReport {
  exportedAt: string;
  budgets: BudgetTotal[];
  firstDate: IsoDate | null;
  lastDate: IsoDate | null;
  ledgers: LedgerTotal[];
  series: SeriesReport[];
  skippedIncome: number;
  skippedIgnored: number;
  /** Anything that couldn't be converted. The backup shouldn't be used while this isn't empty. */
  problems: string[];
}

export interface Conversion {
  backup: Backup;
  report: ConversionReport;
}

/** In-memory tables, so the app's own starter-ledger code builds the categories and ledgers. */
function memoryTable<T>() {
  const rows: T[] = [];
  return {
    rows,
    toArray: async () => [...rows],
    bulkAdd: async (added: T[]) => {
      rows.push(...added);
    },
  };
}

const text = (value: CellValue | undefined): string | null =>
  value === null || value === undefined || value === '' ? null : String(value).trim() || null;

/** The calendar date of an instant in a time zone, as YYYY-MM-DD. */
export function dateIn(instant: string, timeZone: string): IsoDate {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a date: ${instant}`);
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    date,
  );
}

/** Pounds as a float (with float noise such as 9.629999999999999) to whole pence. */
export const toPence = (pounds: number) => Math.round(pounds * 100);

interface Payment {
  sourceId: string;
  date: IsoDate;
  amount: number;
  note: string | null;
}

/**
 * Converts Budget's portable `.xlsx` export (already read into sheets) into a
 * Tally backup: the four starter ledgers, every expense, and bills and
 * subscriptions as recurring payments. Income is skipped.
 */
export async function convertBudget(
  sheets: Map<string, SheetRow[]>,
  now: Date,
  budgetInputs: readonly BudgetInput[] = [],
  paymentNames: readonly PaymentName[] = [],
  totalInputs: readonly TotalInput[] = [],
): Promise<Conversion> {
  const problems: string[] = [];
  const sheet = (name: string) => {
    const rows = sheets.get(name);
    if (!rows) throw new Error(`The export has no ${name} sheet. Is this Budget's portable .xlsx export?`);
    return rows;
  };

  const manifest = new Map(sheet('_Manifest').map((row) => [text(row['key']), text(row['value'])]));
  if (manifest.get('format_id') !== 'com.budget.portable-xlsx') {
    throw new Error("This isn't Budget's portable .xlsx export (format_id doesn't match).");
  }
  if (manifest.get('base_currency') !== 'GBP') problems.push(`Base currency is ${manifest.get('base_currency')}, not GBP.`);
  const timeZone = manifest.get('timezone') ?? 'Europe/London';
  const exportedAt = manifest.get('exported_at_utc') ?? now.toISOString();
  const exportMonth = monthOf(dateIn(exportedAt, timeZone));

  // The app's starter categories and ledgers.
  const tables = {
    categories: memoryTable<Category>(),
    subcategories: memoryTable<Subcategory>(),
    ledgers: memoryTable<Ledger>(),
    ledgerCategories: memoryTable<LedgerCategory>(),
  };
  await addMissingStarterLedgers(tables, now);
  const sync = { ownerId: null, updatedAt: now.toISOString(), deletedAt: null };

  const ledgerByName = new Map(tables.ledgers.rows.map((l) => [l.name, l]));
  const byName = new Map(tables.categories.rows.map((c) => [c.name, c]));
  // Accept older budgets files while reports and the backup use today's names.
  const budgetAliases: Readonly<Record<string, string>> = {
    ...RENAMED_IN_V9,
    'Home & utilities': 'Utilities',
    'Apps & services': 'Subscriptions',
  };
  const categoryByName = { get: (name: string) => byName.get(budgetAliases[name] ?? name) };
  // The built-in Subscriptions, placed at the end of a ledger the first time that ledger needs it, as the app does.
  const ensureSubscriptions = (ledgerName: string) => {
    const ledger = ledgerByName.get(ledgerName);
    if (!ledger) return;
    let category = byName.get(SUBSCRIPTIONS_CATEGORY.name);
    if (!category) {
      category = {
        id: importedId('category', 'subscriptions'),
        ...SUBSCRIPTIONS_CATEGORY,
        sortOrder: Math.max(-1, ...tables.categories.rows.map((c) => c.sortOrder)) + 1,
        archived: false,
        builtIn: 'subscriptions',
        ...sync,
      };
      tables.categories.rows.push(category);
      byName.set(category.name, category);
    }
    const inLedger = tables.ledgerCategories.rows.filter((lc) => lc.ledgerId === ledger.id);
    if (inLedger.some((lc) => lc.categoryId === category.id)) return;
    tables.ledgerCategories.rows.push({
      id: importedId('ledger-category', `${ledger.name}/subscriptions`),
      ledgerId: ledger.id,
      categoryId: category.id,
      sortOrder: Math.max(-1, ...inLedger.map((lc) => lc.sortOrder)) + 1,
      archived: false,
      ...sync,
    });
  };
  const resolve = (target: Target) => {
    const ledger = ledgerByName.get(target.ledger);
    const category = categoryByName.get(target.category);
    const ledgerCategory = tables.ledgerCategories.rows.find(
      (lc) => lc.ledgerId === ledger?.id && lc.categoryId === category?.id,
    );
    if (!ledger || !category || !ledgerCategory) throw new Error(`No ${target.category} in ${target.ledger}`);
    const subcategory =
      target.subcategory === null
        ? null
        : tables.subcategories.rows.find((s) => s.categoryId === category.id && s.name === target.subcategory);
    if (subcategory === undefined) throw new Error(`No ${target.subcategory} in ${target.category}`);
    return { ledger, category, ledgerCategoryId: ledgerCategory.id, subcategoryId: subcategory?.id ?? null };
  };

  const expenses: Expense[] = [];
  const recurring: Recurring[] = [];
  const series: SeriesReport[] = [];
  let skippedIncome = 0;
  let skippedIgnored = 0;

  const amountOf = (value: CellValue | undefined, where: string): number | null => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      problems.push(`${where}: the amount is missing.`);
      return null;
    }
    const pence = toPence(value);
    if (pence <= 0) {
      problems.push(`${where}: the amount ${value} isn't positive.`);
      return null;
    }
    return pence;
  };

  // Records: plain expenses, and bills grouped by booking_id.
  const bookings = new Map<string, { target: Target; payments: Payment[] }>();
  for (const row of sheet('Records')) {
    const id = text(row['source_uid']);
    if (!id) {
      problems.push('A record has no source_uid.');
      continue;
    }
    if (text(row['record_type']) === 'income' || row['is_income'] === true) {
      skippedIncome++;
      continue;
    }
    if (row['ignore'] === true || row['ignore_from_expend'] === true) {
      skippedIgnored++;
      continue;
    }
    const where = `Record ${id}`;
    const currency = text(row['original_currency']);
    if (currency !== 'GBP') {
      problems.push(`${where}: currency ${currency}, not GBP.`);
      continue;
    }
    const ledgerName = text(row['ledger_name']) ?? '';
    const categoryName = text(row['category_name']) ?? '';
    const subcategoryName = text(row['subcategory_name']);
    const target = mapCategory(ledgerName, categoryName, subcategoryName);
    if (!target) {
      problems.push(`No mapping for ${ledgerName} > ${categoryName} > ${subcategoryName ?? '(none)'}.`);
      continue;
    }
    const occurredAt = text(row['occurred_at_utc']);
    if (!occurredAt) {
      problems.push(`${where}: the date is missing.`);
      continue;
    }
    const amount = amountOf(row['original_amount'], where);
    if (amount === null) continue;
    const payment: Payment = {
      sourceId: id,
      date: dateIn(occurredAt, text(row['timezone']) ?? timeZone),
      amount,
      note: cleanNote(text(row['note']) ?? ''),
    };

    const bookingId = text(row['booking_id']);
    if (bookingId) {
      const group = bookings.get(bookingId) ?? { target, payments: [] };
      group.payments.push(payment);
      bookings.set(bookingId, group);
      continue;
    }
    const { ledgerCategoryId, subcategoryId } = resolve(target);
    expenses.push({
      id: importedId('record', id),
      ledgerCategoryId,
      subcategoryId,
      amount: payment.amount,
      date: payment.date,
      note: payment.note,
      recurringId: null,
      ...sync,
    });
  }

  /**
   * Adds a recurring payment and its past payments. Each payment takes the ID
   * the catch-up would give its month, so the catch-up never adds it again.
   * Months with no payment get a deleted placeholder for the same reason.
   */
  const addSeries = (input: {
    id: Id;
    /** The payment's own name, such as Rent or Netflix, before any rename. */
    name: string;
    kind: RecurringKind;
    target: Target;
    every: RecurringEvery;
    startDate: IsoDate;
    endDate: IsoDate | null;
    payments: Payment[];
  }) => {
    const { ledgerCategoryId } = resolve({ ...input.target, subcategory: null });
    const payments = [...input.payments].sort((a, b) => a.date.localeCompare(b.date));
    const last = payments.at(-1);
    const name = renamed(paymentNames, input.name, last?.amount ?? 0);
    // Lists show the payment's name as the title, so a note that only repeats it is dropped.
    const ownNote = (note: string | null) => (note !== null && [input.name, name].some((n) => sameName(n, note)) ? null : note);
    const label = `${input.target.category} > ${name}`;
    const rule: Recurring = {
      id: input.id,
      name,
      note: null,
      kind: input.kind,
      ledgerCategoryId,
      amount: last?.amount ?? 0,
      every: input.every,
      startDate: input.startDate,
      endDate: input.endDate,
      paused: false,
      ...sync,
    };
    if (rule.amount <= 0) {
      problems.push(`${label}: no payments to take the amount from.`);
      return;
    }
    recurring.push(rule);

    const period = (date: IsoDate) => (input.every === 'month' ? monthOf(date) : date.slice(0, 4));
    const upTo = last && last.date > input.startDate ? last.date : input.startDate;
    const due = new Map(dueDates(rule, upTo).map((date) => [period(date), date]));
    const used = new Set<IsoDate>();
    for (const payment of payments) {
      const dueDate = due.get(period(payment.date));
      const id =
        dueDate !== undefined && !used.has(dueDate)
          ? recurringExpenseId(rule.id, dueDate)
          : importedId('payment', payment.sourceId);
      if (dueDate !== undefined) used.add(dueDate);
      expenses.push({
        id,
        ledgerCategoryId,
        subcategoryId: null,
        amount: payment.amount,
        date: payment.date,
        // Its own note only: the row's title is already the payment's name.
        note: ownNote(payment.note),
        recurringId: rule.id,
        ...sync,
      });
    }
    const missedMonths = [...due.values()].filter((date) => !used.has(date) && (!last || date <= last.date));
    for (const date of missedMonths) {
      expenses.push({
        id: recurringExpenseId(rule.id, date),
        ledgerCategoryId,
        subcategoryId: null,
        amount: rule.amount,
        date,
        note: rule.note,
        recurringId: rule.id,
        ...sync,
        deletedAt: now.toISOString(),
      });
    }
    series.push({
      name: label,
      kind: input.kind,
      amount: rule.amount,
      every: rule.every,
      startDate: rule.startDate,
      endDate: rule.endDate,
      payments: payments.length,
      missedMonths,
    });
  };

  // Bills: Budget's bookings, monthly from the first payment. A series with no
  // payment this month or last has ended on its last payment.
  for (const [bookingId, { target, payments }] of bookings) {
    const sorted = [...payments].sort((a, b) => a.date.localeCompare(b.date));
    const first = sorted[0]!;
    const last = sorted.at(-1)!;
    const lastMonth = monthOf(last.date);
    const ended = lastMonth < previousMonth(exportMonth);
    addSeries({
      id: importedId('booking', bookingId),
      name: target.payment ?? target.subcategory ?? target.category,
      kind: 'bill',
      target,
      every: 'month',
      startDate: first.date,
      endDate: ended ? last.date : null,
      payments: sorted,
    });
  }

  // Subscriptions, with their payments from a separate sheet.
  const subscriptionPayments = new Map<string, Payment[]>();
  for (const row of sheet('SubscriptionRecords')) {
    const id = text(row['source_uid']);
    const subscriptionId = text(row['subscription_id']);
    const occurredAt = text(row['occurred_at_utc']);
    if (!id || !subscriptionId || !occurredAt) {
      problems.push('A subscription payment is missing its ID, subscription or date.');
      continue;
    }
    const amount = amountOf(row['amount'], `Subscription payment ${id}`);
    if (amount === null) continue;
    const list = subscriptionPayments.get(subscriptionId) ?? [];
    list.push({ sourceId: id, date: dateIn(occurredAt, timeZone), amount, note: cleanNote(text(row['note']) ?? '') });
    subscriptionPayments.set(subscriptionId, list);
  }
  for (const row of sheet('SubscriptionModels')) {
    const id = text(row['source_uid']);
    const name = text(row['name']);
    const firstBill = text(row['payment_date_utc']);
    if (!id || !name || !firstBill) {
      problems.push('A subscription is missing its ID, name or first bill date.');
      continue;
    }
    const cycle = text(row['Cycle']);
    const every: RecurringEvery | null = cycle === 'Monthly' ? 'month' : cycle === 'Yearly' ? 'year' : null;
    if (every === null) {
      problems.push(`Subscription ${name}: unknown cycle ${cycle}.`);
      continue;
    }
    // Monthly subscriptions go to Everyday; yearly ones (annual plans) to Shopping. Each is named after itself.
    const target: Target = { ledger: every === 'month' ? 'Everyday' : 'Shopping', category: 'Subscriptions', subcategory: null };
    ensureSubscriptions(target.ledger);
    const payments = subscriptionPayments.get(id) ?? [];
    const firstDate = dateIn(firstBill, timeZone);
    const earliest = payments.reduce((min, p) => (p.date < min ? p.date : min), firstDate);
    const end = text(row['end_date_utc']);
    addSeries({
      id: importedId('subscription', id),
      name,
      kind: 'subscription',
      target,
      every,
      startDate: earliest,
      endDate: end ? dateIn(end, timeZone) : null,
      payments,
    });
  }

  // Starting budgets, given per category in each ledger.
  const budgets: Budget[] = [];
  const budgetTotals = new Map<string, BudgetTotal>();
  for (const input of budgetInputs) {
    if ((budgetAliases[input.category] ?? input.category) === SUBSCRIPTIONS_CATEGORY.name) ensureSubscriptions(input.ledger);
    const ledger = ledgerByName.get(input.ledger);
    const category = categoryByName.get(input.category);
    const ledgerCategory = tables.ledgerCategories.rows.find((lc) => lc.ledgerId === ledger?.id && lc.categoryId === category?.id);
    if (!ledger || !ledgerCategory) {
      problems.push(`Budget for ${input.ledger} > ${input.category}: no such category in that ledger.`);
      continue;
    }
    const pattern = ledger.period === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/;
    if (!pattern.test(input.startsFrom)) {
      problems.push(`Budget for ${input.ledger} > ${input.category}: "${input.startsFrom}" isn't a ${ledger.period}.`);
      continue;
    }
    budgets.push({
      id: importedId('budget', `${ledger.name}/${input.category}/${input.startsFrom}`),
      ledgerCategoryId: ledgerCategory.id,
      startsFrom: input.startsFrom,
      amount: input.amount,
      ...sync,
    });
    const key = `${ledger.name}/${input.startsFrom}`;
    const total = budgetTotals.get(key) ?? { ledger: ledger.name, startsFrom: input.startsFrom, total: 0 };
    total.total += input.amount;
    budgetTotals.set(key, total);
  }
  const duplicateBudgets = budgets.length - new Set(budgets.map((b) => b.id)).size;
  if (duplicateBudgets > 0) problems.push(`${duplicateBudgets} budgets are given twice.`);

  // A ledger's own totals, where the budgets file gives them: category budgets
  // are then limits, and the total can be less than they add up to.
  const ledgerBudgets: LedgerBudget[] = [];
  const ownTotals = new Map<string, TotalInput[]>();
  for (const input of totalInputs) {
    const ledger = ledgerByName.get(input.ledger);
    if (!ledger) {
      problems.push(`Total for ${input.ledger}: no such ledger.`);
      continue;
    }
    const pattern = ledger.period === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/;
    if (!pattern.test(input.startsFrom)) {
      problems.push(`Total for ${input.ledger}: "${input.startsFrom}" isn't a ${ledger.period}.`);
      continue;
    }
    const own = ownTotals.get(ledger.id) ?? [];
    if (own.some((t) => t.startsFrom === input.startsFrom)) {
      problems.push(`Total for ${input.ledger} from ${input.startsFrom} is given twice.`);
      continue;
    }
    ownTotals.set(ledger.id, [...own, input]);
    ledgerBudgets.push({
      id: importedId('ledger-budget', `${ledger.name}/${input.startsFrom}`),
      ledgerId: ledger.id,
      startsFrom: input.startsFrom,
      amount: input.amount,
      auto: false,
      ...sync,
    });
    const key = `${ledger.name}/${input.startsFrom}`;
    const report = budgetTotals.get(key) ?? { ledger: ledger.name, startsFrom: input.startsFrom, total: 0 };
    report.own = input.amount;
    budgetTotals.set(key, report);
  }

  // Any other ledger with budgets gets a total that adds up its category
  // budgets, from its first budgeted period, as the app's "Add up category budgets".
  for (const ledger of tables.ledgers.rows) {
    if (ownTotals.has(ledger.id)) continue;
    const first = [...budgetTotals.values()]
      .filter((t) => t.ledger === ledger.name && t.total > 0)
      .sort((a, b) => a.startsFrom.localeCompare(b.startsFrom))[0];
    if (!first) continue;
    ledgerBudgets.push({
      id: importedId('ledger-budget', `${ledger.name}/${first.startsFrom}`),
      ledgerId: ledger.id,
      startsFrom: first.startsFrom,
      amount: first.total,
      auto: true,
      ...sync,
    });
  }

  const live = expenses.filter((e) => e.deletedAt === null);
  const dates = live.map((e) => e.date).sort();
  const ledgerOf = new Map(tables.ledgerCategories.rows.map((lc) => [lc.id, lc.ledgerId]));
  const ledgers: LedgerTotal[] = tables.ledgers.rows.map((ledger) => {
    const own = live.filter((e) => ledgerOf.get(e.ledgerCategoryId) === ledger.id);
    return {
      ledger: ledger.name as TallyLedger,
      expenses: own.length,
      total: own.reduce((sum, e) => sum + e.amount, 0),
    };
  });

  const duplicateIds = expenses.length - new Set(expenses.map((e) => e.id)).size;
  if (duplicateIds > 0) problems.push(`${duplicateIds} expenses share an ID.`);

  return {
    backup: {
      format: BACKUP_FORMAT,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: now.toISOString(),
      tables: {
        categories: tables.categories.rows,
        subcategories: tables.subcategories.rows,
        ledgers: tables.ledgers.rows,
        ledgerCategories: tables.ledgerCategories.rows,
        budgets,
        ledgerBudgets,
        recurring,
        expenses,
      },
    },
    report: {
      exportedAt,
      budgets: [...budgetTotals.values()],
      firstDate: dates[0] ?? null,
      lastDate: dates.at(-1) ?? null,
      ledgers,
      series,
      skippedIncome,
      skippedIgnored,
      problems,
    },
  };
}

/** "2026-11" → "2026-10". */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
