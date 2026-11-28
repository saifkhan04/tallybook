import { planBudgetSave, type Budget, type PeriodKey } from '../domain/budget.ts';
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

/** Every budget row in every ledger, all periods, leaving out deleted ones. */
export async function listBudgets(db: TallyDatabase): Promise<Budget[]> {
  return (await db.budgets.toArray()).filter(live);
}
