import { budgetInForce, planBudgetSave, type Budget, type PeriodKey } from '../domain/budget.ts';
import type { Id } from '../domain/model.ts';
import type { Pence } from '../domain/money.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

/** Every budget row of a ledger's categories, all periods, leaving out deleted ones. */
export async function listLedgerBudgets(db: TallyDatabase, ledgerId: Id): Promise<Budget[]> {
  const ledgerCategoryIds = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).map((lc) => lc.id);
  return (await db.budgets.where('ledgerCategoryId').anyOf(ledgerCategoryIds).toArray()).filter(live);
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
