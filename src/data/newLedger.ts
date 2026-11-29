import { checkName, cleanName } from '../domain/category.ts';
import {
  CATEGORY_COLOURS,
  isSubscriptions,
  type Category,
  type CategoryColour,
  type Id,
  type Ledger,
  type Subcategory,
} from '../domain/model.ts';
import { LEDGER_TEMPLATES, STARTER_CATEGORIES, type CategoryTemplate, type LedgerTemplate } from '../domain/templates.ts';
import { restoreCategory } from './categories.ts';
import type { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { LedgerChangeError, type LedgerFields } from './ledgerSettings.ts';
import { live, syncFields } from './rows.ts';

/** A category a new ledger can start with. */
export type CategoryChoice =
  /** One in the shared list. An archived one (offered only by a template) comes back when the ledger is made. */
  | { kind: 'saved'; category: Category }
  /** A template's category that isn't in the shared list any more; made with its subcategories. */
  | { kind: 'starter'; template: CategoryTemplate }
  /** One named while setting up the ledger; made as a one-off category. */
  | { kind: 'typed'; name: string };

/** The icon a category named while setting up a ledger starts with; it can be changed in Settings › Categories. */
export const TYPED_CATEGORY_ICON = 'target';

const lower = (name: string) => cleanName(name).toLocaleLowerCase('en-GB');

export const choiceName = (choice: CategoryChoice): string =>
  choice.kind === 'saved' ? choice.category.name : choice.kind === 'starter' ? choice.template.name : choice.name;

/** Tells choices apart: by id for a saved category, by name for the others. */
export const choiceKey = (choice: CategoryChoice): string =>
  choice.kind === 'saved' ? choice.category.id : `${choice.kind}:${lower(choiceName(choice))}`;

/** What setting up a new ledger needs. */
export interface NewLedgerView {
  templates: readonly LedgerTemplate[];
  /** The shared list in its order, then any template category it no longer has (archived, renamed or deleted). */
  options: CategoryChoice[];
  /** Every ledger's name, archived ones included, which a new one must differ from. */
  ledgerNames: string[];
}

export async function getNewLedgerView(db: TallyDatabase): Promise<NewLedgerView> {
  const [categories, ledgers] = await Promise.all([db.categories.toArray(), db.ledgers.toArray()]);
  // Subscriptions is placed by itself with a ledger's first subscription, never chosen.
  const saved = categories.filter((c) => live(c) && !isSubscriptions(c)).sort((a, b) => a.sortOrder - b.sortOrder);
  const byName = new Map(saved.map((c) => [lower(c.name), c]));
  const options: CategoryChoice[] = saved.filter((c) => !c.archived).map((category) => ({ kind: 'saved', category }));
  const offered = new Set(options.map((o) => lower(choiceName(o))));
  for (const template of LEDGER_TEMPLATES) {
    for (const name of template.categories) {
      if (offered.has(lower(name))) continue;
      offered.add(lower(name));
      const found = byName.get(lower(name));
      const starter = STARTER_CATEGORIES.find((c) => c.name === name);
      if (found) options.push({ kind: 'saved', category: found });
      else if (starter) options.push({ kind: 'starter', template: starter });
    }
  }
  return { templates: LEDGER_TEMPLATES, options, ledgerNames: ledgers.filter(live).map((l) => l.name) };
}

/** A template's categories among the view's options, in the template's order. */
export function templateChoices(view: NewLedgerView, template: LedgerTemplate): CategoryChoice[] {
  return template.categories.flatMap((name) => view.options.filter((o) => lower(choiceName(o)) === lower(name)));
}

/** `base`, or `base 2`, `base 3` and so on, whichever no ledger has yet. */
export function suggestLedgerName(base: string, taken: readonly string[]): string {
  const names = new Set(taken.map(lower));
  if (!names.has(lower(base))) return base;
  let n = 2;
  while (names.has(lower(`${base} ${n}`))) n++;
  return `${base} ${n}`;
}

/**
 * Makes a ledger, last in the switcher, with the chosen categories in the
 * order given and no budgets yet. Archived categories among them come back;
 * template and typed ones not in the shared list are added to it (a typed
 * name that's already there uses that category).
 */
export async function createLedger(
  db: TallyDatabase,
  fields: LedgerFields,
  choices: readonly CategoryChoice[],
  now: Date,
): Promise<Ledger> {
  // Bringing back an archived category restores the payments archiving ended, so recurring is in too.
  const tables = [db.ledgers, db.ledgerCategories, db.categories, db.subcategories, db.budgets, db.recurring];
  return db.transaction('rw', tables, async () => {
    const ledgers = (await db.ledgers.toArray()).filter(live);
    const problem = checkName(fields.name, ledgers.map((l) => l.name));
    if (problem) throw new LedgerChangeError(problem);
    const ledger: Ledger = {
      id: newId(),
      name: cleanName(fields.name),
      icon: fields.icon,
      colour: fields.colour,
      period: fields.period,
      currency: 'GBP',
      sortOrder: Math.max(-1, ...ledgers.map((l) => l.sortOrder)) + 1,
      archived: false,
      hidden: false,
      ...syncFields(now),
    };
    await db.ledgers.add(ledger);

    const categories = (await db.categories.toArray()).filter(live);
    const byName = new Map(categories.map((c) => [lower(c.name), c]));
    let categoryOrder = Math.max(-1, ...categories.map((c) => c.sortOrder)) + 1;

    /** The saved category for a choice, adding it to the shared list or bringing it back as needed. */
    const categoryFor = async (choice: CategoryChoice): Promise<Category | undefined> => {
      const existing =
        choice.kind === 'saved' ? await db.categories.get(choice.category.id) : byName.get(lower(choiceName(choice)));
      if (existing) {
        if (!live(existing)) return undefined;
        if (existing.archived) await restoreCategory(db, existing.id, now);
        return existing;
      }
      if (choice.kind === 'saved') return undefined;
      const name = cleanName(choiceName(choice));
      if (checkName(name, [], 'category') !== null) return undefined;
      const template = choice.kind === 'starter' ? choice.template : null;
      const colour: CategoryColour = template?.colour ?? CATEGORY_COLOURS[categoryOrder % CATEGORY_COLOURS.length]!;
      const category: Category = {
        id: newId(),
        name,
        icon: template?.icon ?? TYPED_CATEGORY_ICON,
        colour,
        sortOrder: categoryOrder++,
        archived: false,
        ...syncFields(now),
      };
      await db.categories.add(category);
      const subcategories: Subcategory[] = (template?.subcategories ?? []).map((sub, index) => ({
        id: newId(),
        categoryId: category.id,
        name: sub,
        sortOrder: index,
        archived: false,
        ...syncFields(now),
      }));
      await db.subcategories.bulkAdd(subcategories);
      byName.set(lower(name), category);
      return category;
    };

    const added = new Set<Id>();
    for (const choice of choices) {
      const category = await categoryFor(choice);
      if (!category || added.has(category.id)) continue;
      await db.ledgerCategories.add({
        id: newId(),
        ledgerId: ledger.id,
        categoryId: category.id,
        sortOrder: added.size,
        archived: false,
        ...syncFields(now),
      });
      added.add(category.id);
    }
    return ledger;
  });
}
