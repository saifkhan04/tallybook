import type { Expense, Id, RecurringKind, Subcategory } from './model.ts';
import { describeEvery, KIND_LABELS, type Recurring } from './recurring.ts';

export type BreakdownMode = 'items' | 'type';

export interface BreakdownShare {
  id: string;
  name: string;
  detail: string;
  kind: RecurringKind | 'subcategory' | 'none' | 'other';
  spent: number;
  percent: number;
  expenseIds: Id[];
}

/**
 * Actual spending in the supplied period, grouped by item and by type.
 * Keep archived/removed subcategories and payments in the lookup: their
 * history still belongs to them, even after a schedule is replaced or ended.
 */
export function categoryBreakdown(
  expenses: readonly Pick<Expense, 'id' | 'amount' | 'subcategoryId' | 'recurringId' | 'deletedAt'>[],
  subcategories: readonly Pick<Subcategory, 'id' | 'name'>[],
  payments: readonly Pick<Recurring, 'id' | 'name' | 'kind' | 'every'>[],
): Record<BreakdownMode, BreakdownShare[]> {
  const subs = new Map(subcategories.map((s) => [s.id, s]));
  const recurring = new Map(payments.map((r) => [r.id, r]));
  const items = new Map<string, BreakdownShare>();
  const types = new Map<string, BreakdownShare>();
  const paymentNames = new Map<RecurringKind, Set<string>>();
  let total = 0;
  const add = (groups: Map<string, BreakdownShare>, group: Omit<BreakdownShare, 'spent' | 'percent' | 'expenseIds'>, e: (typeof expenses)[number]) => {
    const share = groups.get(group.id) ?? { ...group, spent: 0, percent: 0, expenseIds: [] };
    share.spent += e.amount;
    share.expenseIds.push(e.id);
    groups.set(group.id, share);
  };
  for (const e of expenses) {
    if (e.deletedAt !== null) continue;
    total += e.amount;
    const payment = e.recurringId === null ? undefined : recurring.get(e.recurringId);
    if (payment) {
      add(items, { id: `payment:${payment.id}`, name: payment.name, kind: payment.kind,
        detail: `${KIND_LABELS[payment.kind]} · ${describeEvery(payment.every).toLowerCase()}` }, e);
      add(types, { id: payment.kind, name: payment.kind === 'bill' ? 'Bills' : 'Subscriptions', kind: payment.kind, detail: '' }, e);
      const names = paymentNames.get(payment.kind) ?? new Set<string>();
      names.add(payment.name);
      paymentNames.set(payment.kind, names);
    } else {
      const sub = e.subcategoryId === null ? undefined : subs.get(e.subcategoryId);
      add(items, { id: sub ? `subcategory:${sub.id}` : 'none', name: sub?.name ?? 'No subcategory', kind: sub ? 'subcategory' : 'none', detail: '' }, e);
      add(types, { id: 'other', name: 'Other spending', kind: 'other', detail: '' }, e);
    }
  }
  const count = (share: BreakdownShare) => `${share.expenseIds.length} ${share.expenseIds.length === 1 ? 'expense' : 'expenses'}`;
  for (const share of items.values()) {
    if (share.kind === 'subcategory') share.detail = `Subcategory · ${count(share)}`;
    else if (share.kind === 'none') share.detail = count(share);
  }
  for (const share of types.values()) {
    share.detail = share.kind === 'other' ? `Subcategories and one-off expenses · ${count(share)}`
      : [...(paymentNames.get(share.kind as RecurringKind) ?? [])].sort().join(', ');
  }
  const finish = (groups: Map<string, BreakdownShare>) => [...groups.values()].map((share) => ({
    ...share, percent: total > 0 ? Math.round(share.spent / total * 100) : 0,
  })).sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { items: finish(items), type: finish(types) };
}
