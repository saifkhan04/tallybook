import {
  budgetInForce,
  ledgerTotal,
  periodKey,
  planBudgetSave,
  planTotalSave,
  type Budget,
  type LedgerBudget,
  type LedgerTotal,
  type PeriodKey,
} from '../domain/budget.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { Id, Ledger } from '../domain/model.ts';
import type { Pence } from '../domain/money.ts';
import { periodOfKey } from '../domain/period.ts';
import type { TallyDatabase } from './db.ts';
import { listExpensesBetween } from './expenses.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

/** Every budget row of a ledger's categories, all periods, leaving out deleted ones. */
export async function listLedgerBudgets(db: TallyDatabase, ledgerId: Id): Promise<Budget[]> {
  const ledgerCategoryIds = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).map((lc) => lc.id);
  return (await db.budgets.where('ledgerCategoryId').anyOf(ledgerCategoryIds).toArray()).filter(live);
}

/** A ledger's total budget rows, all periods, leaving out deleted ones. */
export async function listLedgerTotals(db: TallyDatabase, ledgerId: Id): Promise<LedgerBudget[]> {
  return (await db.ledgerBudgets.where('ledgerId').equals(ledgerId).toArray()).filter(live);
}

/** Every ledger's total budget rows, all periods, leaving out deleted ones. */
export async function listAllTotals(db: TallyDatabase): Promise<LedgerBudget[]> {
  return (await db.ledgerBudgets.toArray()).filter(live);
}

/**
 * Saves a ledger's budget sheet in one go: its total (an amount, or adding up
 * its categories) and each category's budget, from `startsFrom` onwards.
 */
export async function saveLedgerBudgets(
  db: TallyDatabase,
  ledgerId: Id,
  budgets: { total: { amount: Pence; auto: boolean }; categories: ReadonlyMap<Id, Pence> },
  startsFrom: PeriodKey,
  now: Date,
): Promise<void> {
  const { amount, auto } = budgets.total;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Budgets must be whole pence, 0 or more');
  await db.transaction('rw', db.budgets, db.ledgerBudgets, async () => {
    await saveBudgets(db, budgets.categories, startsFrom, now);
    const existing = await listLedgerTotals(db, ledgerId);
    const sync = syncFields(now);
    const changes = planTotalSave(existing, ledgerId, { amount, auto }, startsFrom, () => ({
      id: newId(),
      ledgerId,
      startsFrom,
      amount,
      auto,
      ...sync,
    }));
    for (const change of changes) {
      if (change.type === 'put') await db.ledgerBudgets.put({ ...change.total, updatedAt: sync.updatedAt });
      else await db.ledgerBudgets.update(change.id, { deletedAt: sync.updatedAt, updatedAt: sync.updatedAt });
    }
  });
}

/**
 * Sets each category's budget from `startsFrom` onwards (amounts by ledger
 * category ID; 0 means no budget). Earlier periods keep their budgets.
 */
export async function saveBudgets(
  db: TallyDatabase,
  amounts: ReadonlyMap<Id, Pence>,
  startsFrom: PeriodKey,
  now: Date,
): Promise<void> {
  if ([...amounts.values()].some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
    throw new Error('Budgets must be whole pence, 0 or more');
  }
  await db.transaction('rw', db.budgets, async () => {
    const existing = (await db.budgets.where('ledgerCategoryId').anyOf([...amounts.keys()]).toArray()).filter(live);
    const sync = syncFields(now);
    const changes = planBudgetSave(existing, amounts, startsFrom, (ledgerCategoryId, amount) => ({
      id: newId(),
      ledgerCategoryId,
      startsFrom,
      amount,
      ...sync,
    }));
    for (const change of changes) {
      if (change.type === 'put') await db.budgets.put({ ...change.budget, updatedAt: sync.updatedAt });
      else await db.budgets.update(change.id, { deletedAt: sync.updatedAt, updatedAt: sync.updatedAt });
    }
  });
}

/** A budget for one period, kept so Undo can put it back exactly. */
export interface BudgetSnapshot {
  ledgerCategoryId: Id;
  key: PeriodKey;
  amount: Pence;
  /** Exact active rows from this period onwards, including future plans. */
  rows: Budget[];
}

/**
 * Sets each ledger category's budget to 0 from its period onwards, and
 * returns the current and planned budget rows for Undo.
 */
export async function zeroBudgets(
  db: TallyDatabase,
  items: readonly { ledgerCategoryId: Id; key: PeriodKey }[],
  now: Date,
): Promise<BudgetSnapshot[]> {
  return db.transaction('rw', db.budgets, async () => {
    const ids = items.map((i) => i.ledgerCategoryId);
    const existing = (await db.budgets.where('ledgerCategoryId').anyOf(ids).toArray()).filter(live);
    const snapshots = items.map(({ ledgerCategoryId, key }) => ({
      ledgerCategoryId,
      key,
      amount: budgetInForce(existing, ledgerCategoryId, key),
      rows: existing.filter((b) => b.ledgerCategoryId === ledgerCategoryId && b.startsFrom >= key),
    }));
    for (const { ledgerCategoryId, key } of items) await saveBudgets(db, new Map([[ledgerCategoryId, 0]]), key, now);
    return snapshots;
  });
}

/** Puts back budgets saved by `zeroBudgets`. */
export async function restoreBudgets(db: TallyDatabase, snapshots: readonly BudgetSnapshot[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', db.budgets, async () => {
    for (const { ledgerCategoryId, key, rows } of snapshots) {
      const savedIds = new Set(rows.map((b) => b.id));
      const current = await db.budgets.where('ledgerCategoryId').equals(ledgerCategoryId).toArray();
      for (const row of current) {
        if (live(row) && row.startsFrom >= key && !savedIds.has(row.id)) {
          await db.budgets.update(row.id, { deletedAt: stamp, updatedAt: stamp });
        }
      }
      for (const row of rows) await db.budgets.put({ ...row, updatedAt: stamp });
    }
  });
}

/**
 * Undoes the 0 budget set when a category was archived or taken out of a
 * ledger: for each ledger category whose latest budget is 0, that row is
 * deleted, so the budget before it applies again.
 */
export async function dropZeroBudgets(db: TallyDatabase, ledgerCategoryIds: readonly Id[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  const budgets = (await db.budgets.where('ledgerCategoryId').anyOf([...ledgerCategoryIds]).toArray()).filter(live);
  for (const id of ledgerCategoryIds) {
    const latest = budgets
      .filter((b) => b.ledgerCategoryId === id)
      .sort((a, b) => b.startsFrom.localeCompare(a.startsFrom))[0];
    if (latest && latest.amount === 0) await db.budgets.update(latest.id, { deletedAt: stamp, updatedAt: stamp });
  }
}

/** Every budget row in every ledger, all periods, leaving out deleted ones. */
export async function listBudgets(db: TallyDatabase): Promise<Budget[]> {
  return (await db.budgets.toArray()).filter(live);
}

/** One ledger's budgets, as Settings › Budgets lists them. */
export interface LedgerBudgetSummary {
  ledger: Ledger;
  /** The total in force this period (0 with none). */
  total: LedgerTotal;
  /** What's been spent in the ledger this period. */
  spent: Pence;
  /** The ledger's categories, and how many of them have their own budget this period. */
  categoryCount: number;
  withBudget: number;
  /** The next change already planned to the total, if any. */
  nextChange: { startsFrom: PeriodKey; total: LedgerTotal } | null;
}

/** Every active ledger, in order, with its total and category budgets this period. */
export async function listBudgetSummaries(db: TallyDatabase, today: IsoDate): Promise<LedgerBudgetSummary[]> {
  const ledgers = (await db.ledgers.orderBy('sortOrder').toArray()).filter((l) => live(l) && !l.archived);
  return Promise.all(
    ledgers.map(async (ledger) => {
      const key = periodKey(ledger.period, today);
      const { first, last } = periodOfKey(ledger.period, key);
      const [placements, categories, budgets, totals, expenses] = await Promise.all([
        db.ledgerCategories.where('ledgerId').equals(ledger.id).toArray(),
        db.categories.toArray(),
        listLedgerBudgets(db, ledger.id),
        listLedgerTotals(db, ledger.id),
        listExpensesBetween(db, ledger.id, first, last),
      ]);
      const shown = new Set(categories.filter((c) => live(c) && !c.archived).map((c) => c.id));
      const ids = placements.filter((lc) => live(lc) && !lc.archived && shown.has(lc.categoryId)).map((lc) => lc.id);
      const later = totals.filter((t) => t.startsFrom > key).sort((a, b) => a.startsFrom.localeCompare(b.startsFrom))[0];
      return {
        ledger,
        total: ledgerTotal(totals, budgets, ledger.id, ids, key),
        spent: expenses.reduce((sum, e) => sum + e.amount, 0),
        categoryCount: ids.length,
        withBudget: ids.filter((id) => budgetInForce(budgets, id, key) > 0).length,
        nextChange: later ? { startsFrom: later.startsFrom, total: ledgerTotal(totals, budgets, ledger.id, ids, later.startsFrom) } : null,
      };
    }),
  );
}
