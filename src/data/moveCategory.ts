import type { Budget } from '../domain/budget.ts';
import { budgetInForce, periodKey } from '../domain/budget.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { Category, Id, Ledger, LedgerCategory } from '../domain/model.ts';
import { sumPence, type Pence } from '../domain/money.ts';
import { recurringStatus, type Recurring } from '../domain/recurring.ts';
import { zeroBudgets } from './budgets.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { catchUpRecurring } from './recurring.ts';
import { live, syncFields } from './rows.ts';

export class MoveCategoryError extends Error {
  readonly problem: 'source-unavailable' | 'destination-unavailable' | 'same-ledger';
  constructor(problem: MoveCategoryError['problem']) {
    super(`Category move refused: ${problem}`);
    this.name = 'MoveCategoryError';
    this.problem = problem;
  }
}

export interface MoveCategoryView {
  source: LedgerCategory;
  ledger: Ledger;
  category: Category;
  destinations: { ledger: Ledger; hasCategory: boolean }[];
  pastExpenses: { count: number; total: Pence };
  futureExpenseCount: number;
  budget: Pence;
  recurringCount: number;
  /** Running payments that aren't monthly: each would land whole in one month of a monthly ledger. */
  notMonthly: { name: string; every: Recurring['every'] }[];
}

async function getSource(db: TallyDatabase, id: Id) {
  const source = await db.ledgerCategories.get(id);
  const [ledger, category] = source
    ? await Promise.all([db.ledgers.get(source.ledgerId), db.categories.get(source.categoryId)])
    : [];
  if (!source || !live(source) || source.archived || !ledger || !live(ledger) || ledger.archived ||
      !category || !live(category) || category.archived) {
    throw new MoveCategoryError('source-unavailable');
  }
  return { source, ledger, category };
}

/** The move sheet, including every active destination (hidden ledgers too). */
export async function getMoveCategoryView(db: TallyDatabase, id: Id, today: IsoDate): Promise<MoveCategoryView | undefined> {
  let source;
  try {
    source = await getSource(db, id);
  } catch (error) {
    if (error instanceof MoveCategoryError) return undefined;
    throw error;
  }
  const [ledgers, placements, expenses, budgets, recurring] = await Promise.all([
    db.ledgers.orderBy('sortOrder').toArray(),
    db.ledgerCategories.where('categoryId').equals(source.category.id).toArray(),
    db.expenses.where('ledgerCategoryId').equals(id).filter(live).toArray(),
    db.budgets.where('ledgerCategoryId').equals(id).toArray(),
    db.recurring.where('ledgerCategoryId').equals(id).toArray(),
  ]);
  const past = expenses.filter((e) => e.date <= today);
  return {
    ...source,
    destinations: ledgers.filter((l) => live(l) && !l.archived && l.id !== source.ledger.id).map((ledger) => ({
      ledger,
      hasCategory: placements.some((lc) => live(lc) && !lc.archived && lc.ledgerId === ledger.id),
    })),
    pastExpenses: { count: past.length, total: sumPence(past.map((e) => e.amount)) },
    futureExpenseCount: expenses.length - past.length,
    budget: budgetInForce(budgets, id, periodKey(source.ledger.period, today)),
    recurringCount: recurring.filter((r) => live(r) && recurringStatus(r, today) !== 'ended').length,
    notMonthly: recurring
      .filter((r) => live(r) && r.every !== 'month' && recurringStatus(r, today) !== 'ended')
      .map((r) => ({ name: r.name, every: r.every })),
  };
}

/** Only rows changed by this move, so Undo leaves the destination's own history and budgets alone. */
export interface CategoryMoveSnapshot {
  source: LedgerCategory;
  destination: LedgerCategory;
  previousDestination: LedgerCategory | null;
  expenseIds: Id[];
  recurringIds: Id[];
  budgets: { before: Budget | null; afterId: Id }[];
}

/**
 * Moves future use of one shared category. Past expenses move only when
 * requested; future-dated ones always move. Recurring IDs stay unchanged,
 * so their next catch-up cannot duplicate earlier payments in either ledger.
 */
export async function moveCategory(
  db: TallyDatabase,
  sourceId: Id,
  destinationLedgerId: Id,
  movePastExpenses: boolean,
  today: IsoDate,
  now: Date,
): Promise<{ categoryName: string; destinationName: string; snapshot: CategoryMoveSnapshot }> {
  const tables = [db.ledgers, db.categories, db.ledgerCategories, db.expenses, db.recurring, db.budgets];
  return db.transaction('rw', tables, async () => {
    const { source, ledger, category } = await getSource(db, sourceId);
    if (ledger.id === destinationLedgerId) throw new MoveCategoryError('same-ledger');
    const targetLedger = await db.ledgers.get(destinationLedgerId);
    if (!targetLedger || !live(targetLedger) || targetLedger.archived) throw new MoveCategoryError('destination-unavailable');

    // Settle payments due here before their rule moves, even after a long offline gap.
    await catchUpRecurring(db, today, now, { ledgerCategoryId: sourceId });
    const stamp = now.toISOString();
    const placements = (await db.ledgerCategories.where('ledgerId').equals(destinationLedgerId).toArray()).filter(live);
    const previousDestination = placements.find((lc) => lc.categoryId === category.id && !lc.archived)
      ?? placements.find((lc) => lc.categoryId === category.id) ?? null;
    const order = Math.max(-1, ...placements.map((lc) => lc.sortOrder)) + 1;
    const destination: LedgerCategory = previousDestination
      ? { ...previousDestination, archived: false, sortOrder: previousDestination.archived ? order : previousDestination.sortOrder, updatedAt: stamp }
      : { id: newId(), ledgerId: destinationLedgerId, categoryId: category.id, sortOrder: order, archived: false, ...syncFields(now) };
    if (!previousDestination || previousDestination.archived) await db.ledgerCategories.put(destination);

    // Include deleted rows: they keep their tombstones and won't be recreated by catch-up.
    const expenses = await db.expenses.where('ledgerCategoryId').equals(sourceId).toArray();
    const expenseIds = expenses.filter((e) => movePastExpenses || e.date > today).map((e) => e.id);
    const recurringIds = (await db.recurring.where('ledgerCategoryId').equals(sourceId).toArray()).filter(live).map((r) => r.id);
    await db.expenses.where('id').anyOf(expenseIds).modify({ ledgerCategoryId: destination.id, updatedAt: stamp });
    await db.recurring.where('id').anyOf(recurringIds).modify({ ledgerCategoryId: destination.id, updatedAt: stamp });

    // Keep all earlier budget periods and stop this category's budget from now on.
    // Save exact rows, including planned changes, rather than only the current amount.
    const before = await db.budgets.where('ledgerCategoryId').equals(sourceId).toArray();
    await zeroBudgets(db, [{ ledgerCategoryId: sourceId, key: periodKey(ledger.period, today) }], now);
    const after = await db.budgets.where('ledgerCategoryId').equals(sourceId).toArray();
    const budgets = after.flatMap((row) => {
      const previous = before.find((b) => b.id === row.id) ?? null;
      return !previous || previous.amount !== row.amount || previous.deletedAt !== row.deletedAt
        ? [{ before: previous, afterId: row.id }] : [];
    });
    await db.ledgerCategories.update(sourceId, { archived: true, updatedAt: stamp });
    return {
      categoryName: category.name,
      destinationName: targetLedger.name,
      snapshot: { source, destination, previousDestination, expenseIds, recurringIds, budgets },
    };
  });
}

/** Restores the move's placements, expenses, schedules and exact budget rows. */
export async function undoMoveCategory(db: TallyDatabase, snapshot: CategoryMoveSnapshot, now: Date): Promise<void> {
  const { source, destination, previousDestination, expenseIds, recurringIds, budgets } = snapshot;
  const stamp = now.toISOString();
  await db.transaction('rw', [db.ledgerCategories, db.expenses, db.recurring, db.budgets], async () => {
    await db.ledgerCategories.put({ ...source, updatedAt: stamp });
    await db.expenses.where('id').anyOf(expenseIds)
      .filter((e) => e.ledgerCategoryId === destination.id)
      .modify({ ledgerCategoryId: source.id, updatedAt: stamp });
    await db.recurring.where('id').anyOf(recurringIds)
      .filter((r) => r.ledgerCategoryId === destination.id)
      .modify({ ledgerCategoryId: source.id, updatedAt: stamp });
    for (const { before, afterId } of budgets) {
      if (before) await db.budgets.put({ ...before, updatedAt: stamp });
      else await db.budgets.update(afterId, { deletedAt: stamp, updatedAt: stamp });
    }
    if (previousDestination?.archived) {
      await db.ledgerCategories.put({ ...previousDestination, updatedAt: stamp });
    } else if (!previousDestination) {
      const references = await Promise.all([
        db.expenses.where('ledgerCategoryId').equals(destination.id).count(),
        db.recurring.where('ledgerCategoryId').equals(destination.id).count(),
        db.budgets.where('ledgerCategoryId').equals(destination.id).count(),
      ]);
      // Anything entered there after the move stays intact and reachable.
      if (references.every((count) => count === 0)) {
        await db.ledgerCategories.update(destination.id, { deletedAt: stamp, updatedAt: stamp });
      }
    }
  });
}
