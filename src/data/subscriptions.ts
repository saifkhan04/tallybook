import { isSubscriptions, SUBSCRIPTIONS_CATEGORY, type Category, type Id } from '../domain/model.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { live, syncFields } from './rows.ts';

/** The built-in Subscriptions category, if it exists yet. */
export async function findSubscriptionsCategory(db: TallyDatabase): Promise<Category | undefined> {
  return (await db.categories.toArray()).find((c) => live(c) && isSubscriptions(c));
}

/**
 * The ledger's Subscriptions, where its subscriptions go: the built-in
 * category is created the first time any ledger needs it, and placed at the
 * end of this ledger the first time this ledger needs it (or brought back if
 * it was taken out). Returns its ledger category id.
 */
export async function subscriptionsPlacement(db: TallyDatabase, ledgerId: Id, now: Date): Promise<Id> {
  return db.transaction('rw', [db.categories, db.ledgerCategories], async () => {
    const stamp = now.toISOString();
    let category = await findSubscriptionsCategory(db);
    if (!category) {
      const all = await db.categories.toArray();
      category = {
        id: newId(),
        ...SUBSCRIPTIONS_CATEGORY,
        sortOrder: Math.max(-1, ...all.map((c) => c.sortOrder)) + 1,
        archived: false,
        builtIn: 'subscriptions',
        ...syncFields(now),
      };
      await db.categories.add(category);
    } else if (category.archived) {
      await db.categories.update(category.id, { archived: false, updatedAt: stamp });
    }
    const inLedger = (await db.ledgerCategories.where('ledgerId').equals(ledgerId).toArray()).filter(live);
    const sortOrder = Math.max(-1, ...inLedger.filter((lc) => !lc.archived).map((lc) => lc.sortOrder)) + 1;
    const existing = inLedger.find((lc) => lc.categoryId === category.id);
    if (existing) {
      if (existing.archived) await db.ledgerCategories.update(existing.id, { archived: false, sortOrder, updatedAt: stamp });
      return existing.id;
    }
    const id = newId();
    await db.ledgerCategories.add({ id, ledgerId, categoryId: category.id, sortOrder, archived: false, ...syncFields(now) });
    return id;
  });
}
