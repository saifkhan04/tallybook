import { ledgerTotal, periodKey } from '../domain/budget.ts';
import { checkName, cleanName, type NameProblem } from '../domain/category.ts';
import type { IsoDate } from '../domain/dates.ts';
import { isSubscriptions, type Category, type CategoryColour, type Id, type Ledger, type LedgerCategory, type Period } from '../domain/model.ts';
import type { Pence } from '../domain/money.ts';
import { recurringStatus } from '../domain/recurring.ts';
import { restoreBudgets, zeroBudgets, type BudgetSnapshot } from './budgets.ts';
import type { TallyDatabase } from './db.ts';
import { endRunningPayments, restoreEndedPayments, type EndedPayment } from './recurring.ts';
import { live } from './rows.ts';

/** A change to a ledger that can't be made, with why. */
export class LedgerChangeError extends Error {
  readonly problem: NameProblem | 'recurring-running' | 'in-use' | 'period-fixed' | 'last-ledger' | 'last-visible-ledger' | 'not-found';
  /** For 'recurring-running': how many recurring payments still run; for 'in-use', how many expenses. */
  readonly count: number;
  constructor(problem: LedgerChangeError['problem'], count = 0) {
    super(`Ledger change refused: ${problem}`);
    this.name = 'LedgerChangeError';
    this.problem = problem;
    this.count = count;
  }
}

/** A ledger in the Ledgers list. */
export interface LedgerListItem {
  ledger: Ledger;
  categoryCount: number;
  /** Its budget for the current month (or year). */
  budget: Pence;
}

/** What the ledger editor shows. */
export interface LedgerEditView {
  ledger: Ledger;
  /** Its categories in its own order, leaving out ones taken out and archived categories. */
  categories: { ledgerCategory: LedgerCategory; category: Category }[];
  /** Categories of the shared list it doesn't have, A to Z, that can be added. */
  otherCategories: Category[];
  /** Its expenses and recurring payments, ended ones included; with none it can be deleted. */
  usage: { expenses: number; recurring: number };
  /** Its period can change only while it has no spending and no budgets. */
  periodFixed: boolean;
}

/** How many recurring payments in these ledger categories haven't ended. */
async function runningRecurring(db: TallyDatabase, ledgerCategoryIds: readonly Id[], today: IsoDate): Promise<number> {
  const recurring = await db.recurring.where('ledgerCategoryId').anyOf([...ledgerCategoryIds]).toArray();
  return recurring.filter((r) => live(r) && recurringStatus(r, today) !== 'ended').length;
}

async function usageOf(db: TallyDatabase, ledgerCategoryIds: readonly Id[]) {
  const ids = [...ledgerCategoryIds];
  const [expenses, recurring] = await Promise.all([
    db.expenses.where('ledgerCategoryId').anyOf(ids).filter(live).count(),
    db.recurring.where('ledgerCategoryId').anyOf(ids).filter(live).count(),
  ]);
  return { expenses, recurring };
}

const ledgerCategoryIdsOf = async (db: TallyDatabase, ledgerId: Id) =>
  (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).filter(live).map((lc) => lc.id);

/** Every ledger, archived ones included, in order, with its categories and current budget. */
export async function listLedgerItems(db: TallyDatabase, today: IsoDate): Promise<LedgerListItem[]> {
  const [ledgers, ledgerCategories, categories, allBudgets, allTotals] = await Promise.all([
    db.ledgers.orderBy('sortOrder').toArray(),
    db.ledgerCategories.toArray(),
    db.categories.toArray(),
    db.budgets.toArray(),
    db.ledgerBudgets.toArray(),
  ]);
  const budgets = allBudgets.filter(live);
  const totals = allTotals.filter(live);
  const shownCategories = new Set(categories.filter((c) => live(c) && !c.archived).map((c) => c.id));
  return ledgers.filter(live).map((ledger) => {
    const ids = ledgerCategories
      .filter((lc) => live(lc) && !lc.archived && lc.ledgerId === ledger.id && shownCategories.has(lc.categoryId))
      .map((lc) => lc.id);
    return {
      ledger,
      categoryCount: ids.length,
      budget: ledgerTotal(totals, budgets, ledger.id, ids, periodKey(ledger.period, today)).amount,
    };
  });
}

export async function getLedgerEditView(db: TallyDatabase, ledgerId: Id): Promise<LedgerEditView | undefined> {
  const ledger = await db.ledgers.get(ledgerId);
  if (!ledger || !live(ledger)) return undefined;
  const [ledgerCategories, categories] = await Promise.all([
    db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray(),
    db.categories.toArray(),
  ]);
  const ids = ledgerCategories.filter(live).map((lc) => lc.id);
  const [usage, budgetCount, totalCount] = await Promise.all([
    usageOf(db, ids),
    db.budgets.where('ledgerCategoryId').anyOf(ids).filter(live).count(),
    db.ledgerBudgets.where('ledgerId').equals(ledgerId).filter(live).count(),
  ]);
  // Subscriptions looks after itself: it's placed with a ledger's first subscription, never added or removed here.
  const byId = new Map(categories.filter((c) => live(c) && !c.archived && !isSubscriptions(c)).map((c) => [c.id, c]));
  const shown = ledgerCategories
    .filter((lc) => live(lc) && !lc.archived && byId.has(lc.categoryId))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((ledgerCategory) => ({ ledgerCategory, category: byId.get(ledgerCategory.categoryId)! }));
  const inLedger = new Set(shown.map((c) => c.category.id));
  return {
    ledger,
    categories: shown,
    otherCategories: [...byId.values()]
      .filter((c) => !inLedger.has(c.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'en-GB')),
    usage,
    periodFixed: usage.expenses + usage.recurring > 0 || budgetCount + totalCount > 0,
  };
}

/** What can be changed about a ledger itself. */
export interface LedgerFields {
  name: string;
  icon: string;
  colour: CategoryColour;
  period: Period;
}

/** Changes a ledger's name, icon, colour or period (the period only while it has no spending or budgets). */
export async function updateLedger(db: TallyDatabase, ledgerId: Id, changes: Partial<LedgerFields>, now: Date): Promise<void> {
  const tables = [db.ledgers, db.ledgerCategories, db.categories, db.expenses, db.recurring, db.budgets, db.ledgerBudgets];
  await db.transaction('rw', tables, async () => {
    const ledger = await db.ledgers.get(ledgerId);
    if (!ledger || !live(ledger)) throw new LedgerChangeError('not-found');
    const update: Partial<Ledger> = { updatedAt: now.toISOString() };
    if (changes.name !== undefined) {
      const others = (await db.ledgers.toArray()).filter((l) => live(l) && l.id !== ledgerId).map((l) => l.name);
      const problem = checkName(changes.name, others);
      if (problem) throw new LedgerChangeError(problem);
      update.name = cleanName(changes.name);
    }
    if (changes.icon !== undefined) update.icon = changes.icon;
    if (changes.colour !== undefined) update.colour = changes.colour;
    if (changes.period !== undefined && changes.period !== ledger.period) {
      const view = await getLedgerEditView(db, ledgerId);
      if (view?.periodFixed) throw new LedgerChangeError('period-fixed');
      update.period = changes.period;
    }
    await db.ledgers.update(ledgerId, update);
  });
}

/** Saves switcher visibility immediately, keeping at least one active ledger shown. */
export async function setLedgerHidden(db: TallyDatabase, ledgerId: Id, hidden: boolean, now: Date): Promise<void> {
  await db.transaction('rw', db.ledgers, async () => {
    const ledger = await db.ledgers.get(ledgerId);
    if (!ledger || !live(ledger) || ledger.archived) throw new LedgerChangeError('not-found');
    if (ledger.hidden === hidden) return;
    if (hidden) {
      const others = (await db.ledgers.toArray()).filter((l) => live(l) && !l.archived && !l.hidden && l.id !== ledgerId);
      if (others.length === 0) throw new LedgerChangeError('last-visible-ledger');
    }
    await db.ledgers.update(ledgerId, { hidden, updatedAt: now.toISOString() });
  });
}

/** Puts the given ledgers in order, keeping other ledgers in their existing places. */
export async function reorderLedgers(db: TallyDatabase, orderedIds: readonly Id[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', db.ledgers, async () => {
    const ledgers = (await db.ledgers.orderBy('sortOrder').toArray()).filter(live);
    const ids = new Set(orderedIds);
    const reordered = [...ids].filter((id) => ledgers.some((l) => l.id === id));
    let next = 0;
    for (const [index, ledger] of ledgers.entries()) {
      const id = ids.has(ledger.id) ? reordered[next++]! : ledger.id;
      await db.ledgers.update(id, { sortOrder: index, updatedAt: stamp });
    }
  });
}

/** Puts a ledger's categories in the given order, which its home tiles and quick add follow. */
export async function reorderLedgerCategories(db: TallyDatabase, orderedIds: readonly Id[], now: Date): Promise<void> {
  const stamp = now.toISOString();
  await db.transaction('rw', db.ledgerCategories, async () => {
    for (const [index, id] of orderedIds.entries()) {
      await db.ledgerCategories.update(id, { sortOrder: index, updatedAt: stamp });
    }
  });
}

/**
 * Takes a category out of a ledger. One never used there (no expenses,
 * recurring payments or budgets) is deleted. Otherwise it's kept for its
 * history: it leaves quick add and the home tiles, and its budget is 0 from
 * this month (or year), so earlier periods keep theirs. Recurring payments
 * still running in it there end today; what they added stays.
 */
export async function removeCategoryFromLedger(
  db: TallyDatabase,
  ledgerCategoryId: Id,
  today: IsoDate,
  now: Date,
): Promise<{ outcome: 'deleted' | 'archived'; snapshots: BudgetSnapshot[]; endedPayments: EndedPayment[] }> {
  const stamp = now.toISOString();
  return db.transaction('rw', [db.ledgers, db.ledgerCategories, db.expenses, db.recurring, db.budgets], async () => {
    const lc = await db.ledgerCategories.get(ledgerCategoryId);
    const ledger = lc && (await db.ledgers.get(lc.ledgerId));
    if (!lc || !live(lc) || !ledger) throw new LedgerChangeError('not-found');
    const endedPayments = await endRunningPayments(db, [lc.id], today, now);
    const usage = await usageOf(db, [lc.id]);
    const budgets = await db.budgets.where('ledgerCategoryId').equals(lc.id).filter(live).count();
    if (usage.expenses + usage.recurring + budgets === 0) {
      await db.ledgerCategories.update(lc.id, { deletedAt: stamp, updatedAt: stamp });
      return { outcome: 'deleted', snapshots: [], endedPayments };
    }
    const snapshots = await zeroBudgets(db, [{ ledgerCategoryId: lc.id, key: periodKey(ledger.period, today) }], now);
    await db.ledgerCategories.update(lc.id, { archived: true, updatedAt: stamp });
    return { outcome: 'archived', snapshots, endedPayments };
  });
}

/** Undoes `removeCategoryFromLedger`, putting back the budget it replaced and the payments it ended. */
export async function restoreCategoryToLedger(
  db: TallyDatabase,
  ledgerCategoryId: Id,
  snapshots: readonly BudgetSnapshot[],
  now: Date,
  endedPayments: readonly EndedPayment[] = [],
): Promise<void> {
  await db.transaction('rw', db.ledgerCategories, db.budgets, db.recurring, async () => {
    await db.ledgerCategories.update(ledgerCategoryId, { archived: false, deletedAt: null, updatedAt: now.toISOString() });
    await restoreBudgets(db, snapshots, now);
    await restoreEndedPayments(db, endedPayments, now);
  });
}

/** Names of the payments still running in a ledger's category, so taking it out can say which will end. */
export async function runningPaymentNames(db: TallyDatabase, ledgerCategoryId: Id, today: IsoDate): Promise<string[]> {
  const recurring = await db.recurring.where('ledgerCategoryId').equals(ledgerCategoryId).toArray();
  return recurring.filter((r) => live(r) && recurringStatus(r, today) !== 'ended').map((r) => r.name);
}

/** The other ledgers still in use, so the last one can't be archived or deleted. */
async function otherActiveLedgers(db: TallyDatabase, ledgerId: Id): Promise<number> {
  return (await db.ledgers.toArray()).filter((l) => live(l) && !l.archived && l.id !== ledgerId).length;
}

/** Called inside archive/delete's transaction, so removing the last shown ledger also promotes its replacement. */
async function ensureVisibleLedger(db: TallyDatabase, now: Date): Promise<void> {
  const active = (await db.ledgers.orderBy('sortOrder').toArray()).filter((l) => live(l) && !l.archived);
  if (active.length > 0 && !active.some((l) => !l.hidden)) {
    await db.ledgers.update(active[0]!.id, { hidden: false, updatedAt: now.toISOString() });
  }
}

/**
 * Archives a ledger: it leaves the switcher, home and quick add, and keeps
 * its history in Reports and Transactions. Refused while a recurring payment
 * runs in it, and for the last ledger in use.
 */
export async function archiveLedger(db: TallyDatabase, ledgerId: Id, today: IsoDate, now: Date): Promise<void> {
  await db.transaction('rw', [db.ledgers, db.ledgerCategories, db.recurring], async () => {
    if ((await otherActiveLedgers(db, ledgerId)) === 0) throw new LedgerChangeError('last-ledger');
    const running = await runningRecurring(db, await ledgerCategoryIdsOf(db, ledgerId), today);
    if (running > 0) throw new LedgerChangeError('recurring-running', running);
    await db.ledgers.update(ledgerId, { archived: true, updatedAt: now.toISOString() });
    await ensureVisibleLedger(db, now);
  });
}

/** Brings back an archived ledger. */
export async function restoreLedger(db: TallyDatabase, ledgerId: Id, now: Date): Promise<void> {
  await db.ledgers.update(ledgerId, { archived: false, updatedAt: now.toISOString() });
}

/**
 * Deletes a ledger that has never had an expense or recurring payment, with
 * its place for each category and its budgets. Returns the time stamped on
 * them, for Undo. One with spending can only be archived.
 */
export async function deleteLedger(db: TallyDatabase, ledgerId: Id, now: Date): Promise<string> {
  const stamp = now.toISOString();
  const tables = [db.ledgers, db.ledgerCategories, db.expenses, db.recurring, db.budgets, db.ledgerBudgets];
  await db.transaction('rw', tables, async () => {
    const ids = await ledgerCategoryIdsOf(db, ledgerId);
    const usage = await usageOf(db, ids);
    if (usage.expenses + usage.recurring > 0) throw new LedgerChangeError('in-use', usage.expenses);
    if ((await otherActiveLedgers(db, ledgerId)) === 0) throw new LedgerChangeError('last-ledger');
    const gone = { deletedAt: stamp, updatedAt: stamp };
    await db.budgets.where('ledgerCategoryId').anyOf(ids).filter(live).modify(gone);
    await db.ledgerBudgets.where('ledgerId').equals(ledgerId).filter(live).modify(gone);
    await db.ledgerCategories.where('id').anyOf(ids).modify(gone);
    await db.ledgers.update(ledgerId, gone);
    await ensureVisibleLedger(db, now);
  });
  return stamp;
}

/** Undoes `deleteLedger`: brings back the rows it deleted at `stamp`. */
export async function undoDeleteLedger(db: TallyDatabase, ledgerId: Id, stamp: string, now: Date): Promise<void> {
  const back = { deletedAt: null, updatedAt: now.toISOString() };
  const deletedThen = <T extends { deletedAt: string | null }>(row: T) => row.deletedAt === stamp;
  await db.transaction('rw', [db.ledgers, db.ledgerCategories, db.budgets, db.ledgerBudgets], async () => {
    const ids = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).filter(deletedThen).map((lc) => lc.id);
    await db.budgets.where('ledgerCategoryId').anyOf(ids).filter(deletedThen).modify(back);
    await db.ledgerBudgets.where('ledgerId').equals(ledgerId).filter(deletedThen).modify(back);
    await db.ledgerCategories.where('id').anyOf(ids).modify(back);
    await db.ledgers.update(ledgerId, back);
  });
}
