/**
 * Schema version 10: Subscriptions becomes a built-in category, and recurring
 * payments get an optional note again.
 *
 * - The live category named exactly Subscriptions is marked built-in, with
 *   its fixed look (repeat icon, violet). It keeps its id, so its history and
 *   budgets stay.
 * - Each recurring payment gets `note: null`.
 * - Expenses a payment added whose note is just the payment's name lose that
 *   note: lists now show the payment's name as their title, so it isn't repeated.
 *
 * Shared by the database upgrade and older backups, so both end up the same.
 * Never change it once version 10 has shipped.
 */

type Row = Record<string, unknown>;

export interface RowsBeforeV10 {
  categories: Row[];
  recurring: Row[];
  expenses: Row[];
}

const isLive = (row: Row) => !row['deletedAt'];

/** Upgrades the rows in place. Returns the rows it changed. */
export function upgradeRowsToV10(rows: RowsBeforeV10): { categories: Row[]; recurring: Row[]; expenses: Row[] } {
  const subscriptions = rows.categories.find((c) => isLive(c) && c['name'] === 'Subscriptions' && !c['builtIn']);
  const categories: Row[] = [];
  if (subscriptions && !rows.categories.some((c) => c['builtIn'] === 'subscriptions')) {
    Object.assign(subscriptions, { builtIn: 'subscriptions', icon: 'repeat', colour: 'violet', archived: false });
    categories.push(subscriptions);
  }
  const names = new Map<unknown, string>();
  for (const payment of rows.recurring) {
    if (payment['note'] === undefined) payment['note'] = null;
    names.set(payment['id'], typeof payment['name'] === 'string' ? payment['name'] : '');
  }
  const expenses: Row[] = [];
  for (const expense of rows.expenses) {
    const name = names.get(expense['recurringId']);
    if (name !== undefined && expense['note'] === name) {
      expense['note'] = null;
      expenses.push(expense);
    }
  }
  return { categories, recurring: rows.recurring, expenses };
}
