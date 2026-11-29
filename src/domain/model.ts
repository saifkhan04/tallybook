import type { IsoDate } from './dates.ts';
import type { Pence } from './money.ts';

/** A random UUID, created on the device that made the row. */
export type Id = string;

/** Colour names from the category palette; the ui layer maps them to theme colours. */
export const CATEGORY_COLOURS = [
  'indigo',
  'violet',
  'teal',
  'amber',
  'green',
  'sky',
  'pink',
  'rose',
  'orange',
  'lime',
  'cyan',
  'slate',
  'blue',
  'fuchsia',
  'emerald',
  'yellow',
  'brown',
  'graphite',
] as const;
export type CategoryColour = (typeof CATEGORY_COLOURS)[number];

/** Fields every stored row has, so it can sync later. */
export interface SyncFields {
  /** The signed-in user who owns the row; null until sync is set up. */
  ownerId: string | null;
  /** When this device last changed the row (ISO instant, UTC). */
  updatedAt: string;
  /** Set instead of deleting, so deletions sync too. */
  deletedAt: string | null;
}

/** What a recurring payment is: a bill (rent, phone) or a subscription (ChatGPT, iCloud). */
export type RecurringKind = 'bill' | 'subscription';

export interface Category extends SyncFields {
  id: Id;
  name: string;
  icon: string;
  colour: CategoryColour;
  sortOrder: number;
  archived: boolean;
  /**
   * Set on the one built-in Subscriptions category. It isn't in the category
   * list and can't be edited or picked for an expense or bill: subscriptions
   * go there by themselves, and it's placed in a ledger with its first one.
   */
  builtIn?: 'subscriptions';
}

/** The built-in Subscriptions category's fixed look. */
export const SUBSCRIPTIONS_CATEGORY = { name: 'Subscriptions', icon: 'repeat', colour: 'violet' } as const;

/** True for the built-in Subscriptions category. */
export const isSubscriptions = (category: Pick<Category, 'builtIn'> | undefined | null): boolean =>
  category?.builtIn === 'subscriptions';

export interface Subcategory extends SyncFields {
  id: Id;
  categoryId: Id;
  name: string;
  sortOrder: number;
  archived: boolean;
}

export type Period = 'month' | 'year';

export interface Ledger extends SyncFields {
  id: Id;
  name: string;
  icon: string;
  colour: CategoryColour;
  period: Period;
  currency: 'GBP';
  sortOrder: number;
  archived: boolean;
  /** Kept under More ledgers in the switcher; still fully usable. */
  hidden: boolean;
}

/** A category placed in a ledger. The same category in two ledgers is two of these. */
export interface LedgerCategory extends SyncFields {
  id: Id;
  ledgerId: Id;
  categoryId: Id;
  sortOrder: number;
  /**
   * Taken out of the ledger, but kept so its past expenses still belong to
   * it: it leaves quick add and the home tiles, and still shows wherever it
   * has spending in the period being looked at.
   */
  archived: boolean;
}

export interface Expense extends SyncFields {
  id: Id;
  ledgerCategoryId: Id;
  subcategoryId: Id | null;
  amount: Pence;
  date: IsoDate;
  note: string | null;
  recurringId: Id | null;
}
