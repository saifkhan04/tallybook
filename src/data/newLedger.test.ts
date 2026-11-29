// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveCategory, createCategory, deleteCategory } from './categories.ts';
import { TallyDatabase } from './db.ts';
import { newId } from './ids.ts';
import { LedgerChangeError } from './ledgerSettings.ts';
import { getLedgerView, listLedgers } from './ledgers.ts';
import {
  choiceKey,
  choiceName,
  createLedger,
  getNewLedgerView,
  suggestLedgerName,
  templateChoices,
  type CategoryChoice,
} from './newLedger.ts';
import { seedIfEmpty } from './seed.ts';

const now = new Date('2026-11-29T09:30:00Z');
const today = '2026-11-29';
let db: TallyDatabase;

beforeEach(async () => {
  db = new TallyDatabase(`test-${newId()}`);
  await seedIfEmpty(db, now);
});

afterEach(async () => {
  await db.delete();
});

const fields = { name: 'Japan 2027', icon: 'plane', colour: 'cyan', period: 'year' } as const;

async function travelChoices(): Promise<CategoryChoice[]> {
  const view = await getNewLedgerView(db);
  return templateChoices(view, view.templates.find((t) => t.key === 'travel')!);
}

async function categoryNames(ledgerId: string) {
  const view = (await getLedgerView(db, ledgerId))!;
  return view.categories.map((c) => c.category.name);
}

describe('setting up a new ledger', () => {
  it('offers the shared list in its order, and picks a template’s categories in the template’s order', async () => {
    const view = await getNewLedgerView(db);
    expect(view.options.map(choiceName).slice(0, 3)).toEqual(['Bills', 'Subscriptions', 'Dining']);
    expect(view.options.every((o) => o.kind === 'saved')).toBe(true);
    expect((await travelChoices()).map(choiceName)).toEqual([
      'Flights',
      'Accommodation',
      'Visa and documents',
      'Transport',
      'Food and drink',
      'Entertainment',
      'Shopping',
    ]);
  });

  it('suggests a name no ledger has yet', () => {
    expect(suggestLedgerName('Holiday', ['Everyday'])).toBe('Holiday');
    expect(suggestLedgerName('Travel', ['Travel', 'travel 2'])).toBe('Travel 3');
  });

  it('still offers a template category that was archived, deleted or renamed', async () => {
    const view = await getNewLedgerView(db);
    const byName = (name: string) => view.options.find((o) => choiceName(o) === name);
    const flights = byName('Flights');
    const charity = byName('Charity');
    if (flights?.kind !== 'saved' || charity?.kind !== 'saved') throw new Error('expected saved categories');
    await archiveCategory(db, flights.category.id, today, now);
    await deleteCategory(db, charity.category.id, now);

    const after = await getNewLedgerView(db);
    const names = after.options.map(choiceName);
    expect(names.slice(-2)).toEqual(['Charity', 'Flights']);
    expect(after.options.find((o) => choiceName(o) === 'Flights')?.kind).toBe('saved');
    expect(after.options.find((o) => choiceName(o) === 'Charity')?.kind).toBe('starter');
  });
});

describe('creating a ledger', () => {
  it('adds it last, with the chosen categories in order and no budgets', async () => {
    const ledger = await createLedger(db, fields, await travelChoices(), now);
    const ledgers = await listLedgers(db);
    expect(ledgers.at(-1)?.id).toBe(ledger.id);
    expect(ledger).toMatchObject({ name: 'Japan 2027', icon: 'plane', colour: 'cyan', period: 'year', archived: false, hidden: false });
    expect(await categoryNames(ledger.id)).toEqual([
      'Flights',
      'Accommodation',
      'Visa and documents',
      'Transport',
      'Food and drink',
      'Entertainment',
      'Shopping',
    ]);
    expect(await db.budgets.count()).toBe(0);
  });

  it('shares categories with other ledgers instead of copying them', async () => {
    const before = await db.categories.count();
    await createLedger(db, fields, await travelChoices(), now);
    expect(await db.categories.count()).toBe(before);
  });

  it('refuses a name already used, or no name', async () => {
    const refusal = async (name: string) =>
      createLedger(db, { ...fields, name }, [], now).then(
        () => null,
        (error: unknown) => (error instanceof LedgerChangeError ? error.problem : 'other'),
      );
    expect(await refusal(' everyday ')).toBe('name-taken');
    expect(await refusal('  ')).toBe('name-missing');
    expect((await listLedgers(db)).length).toBe(4);
  });

  it('brings back an archived category and makes a deleted template one again, with its subcategories', async () => {
    const view = await getNewLedgerView(db);
    const find = (name: string) => view.options.find((o) => choiceName(o) === name);
    const flights = find('Flights');
    const accommodation = find('Accommodation');
    if (flights?.kind !== 'saved' || accommodation?.kind !== 'saved') throw new Error('expected saved categories');
    await archiveCategory(db, flights.category.id, today, now);
    await deleteCategory(db, accommodation.category.id, now);

    const choices = await travelChoices();
    expect(choices.find((c) => choiceName(c) === 'Accommodation')?.kind).toBe('starter');
    const ledger = await createLedger(db, fields, choices, now);

    expect(await categoryNames(ledger.id)).toContain('Flights');
    expect((await db.categories.get(flights.category.id))?.archived).toBe(false);
    const made = (await db.categories.toArray()).find((c) => c.name === 'Accommodation' && c.deletedAt === null)!;
    expect(made.id).not.toBe(accommodation.category.id);
    const subs = await db.subcategories.where('categoryId').equals(made.id).sortBy('sortOrder');
    expect(subs.map((s) => s.name)).toEqual(['Hotel', 'Airbnb', 'Hostel']);
  });

  it('makes typed categories one-off, and uses an existing one with the same name', async () => {
    const ledger = await createLedger(
      db,
      { ...fields, name: 'Wedding', period: 'month' },
      [
        { kind: 'typed', name: '  Venue  hire ' },
        { kind: 'typed', name: 'gifts' },
        { kind: 'typed', name: 'Venue hire' },
      ],
      now,
    );
    expect(await categoryNames(ledger.id)).toEqual(['Venue hire', 'Gifts']);
    const venue = (await db.categories.toArray()).find((c) => c.name === 'Venue hire')!;
    expect(venue).toMatchObject({ icon: 'target', recurring: null, archived: false });
  });

  it('keeps a category made earlier in the setup choices', async () => {
    const pets = await createCategory(db, { name: 'Pets', icon: 'paw', colour: 'brown' }, [], now);
    const view = await getNewLedgerView(db);
    const choice = view.options.find((o) => choiceKey(o) === pets.id)!;
    const ledger = await createLedger(db, { ...fields, name: 'Home life' }, [choice], now);
    expect(await categoryNames(ledger.id)).toEqual(['Pets']);
  });
});
