import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBackup } from '../data/backup.ts';
import { getDatabase } from '../data/db.ts';
import { addRecurring } from '../data/recurring.ts';
import { seedIfEmpty } from '../data/seed.ts';
import { subscriptionsPlacement } from '../data/subscriptions.ts';
import App from './App.tsx';

const tabs = () => within(screen.getByRole('navigation', { name: 'Tabs' }));

// Most tests start as an existing user does: with the starter ledgers saved.
beforeEach(async () => {
  await seedIfEmpty(getDatabase(), new Date());
});

afterEach(async () => {
  cleanup();
  window.history.replaceState(null, '', '/');
  window.sessionStorage.clear();
  const db = getDatabase();
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
});

it('adds an expense with quick add, counts it on home and lists it in Transactions', async () => {
  render(<App />);

  expect(await screen.findByRole('heading', { name: 'Everyday', level: 1 })).toBeTruthy();
  expect(await screen.findByText('No expenses yet this month')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add expense' });
  expect(document.activeElement).toBe(dialog);
  const sheet = within(dialog);
  const save = sheet.getByRole('button', { name: /^Add £|^Add$/ });
  expect((save as HTMLButtonElement).disabled).toBe(true);

  for (const key of ['6', 'Decimal point', '4', '5']) fireEvent.click(sheet.getByRole('button', { name: key }));
  expect((save as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(await sheet.findByRole('button', { name: /Food on the go/ }));
  expect(sheet.getByRole('group', { name: 'Subcategory (optional)' })).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Quick bites' }));
  fireEvent.change(sheet.getByLabelText('Note'), { target: { value: '  Sandwich and coffee ' } });

  expect(save.getAttribute('aria-label')).toBe('Add £6.45');
  expect((save as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(save);
  });

  expect(await screen.findByText('1 expense')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Home shows totals and tiles; the expense itself is listed in Transactions.
  expect(screen.queryByText('Sandwich and coffee')).toBeNull();
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  // One-off expenses take their category as the title; the subcategory and note are the hint.
  expect(await screen.findByText('Quick bites · Sandwich and coffee')).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Food on the go/ })).toBeTruthy();
});

it('shows quick add only on Home, including when leaving for a category detail', async () => {
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Add expense' })).toBeTruthy();

  for (const name of ['Transactions', 'Reports', 'Settings']) {
    fireEvent.click(tabs().getByRole('button', { name }));
    expect(await screen.findByRole('heading', { name, level: 1 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add expense' })).toBeNull();
    expect(tabs().getAllByRole('button')).toHaveLength(4);
  }

  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Groceries/ }));
  expect(await screen.findByRole('heading', { name: 'Groceries', level: 1 })).toBeTruthy();
  expect(tabs().getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  expect(screen.queryByRole('button', { name: 'Add expense' })).toBeNull();

  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  expect(await screen.findByRole('dialog', { name: 'Add expense' })).toBeTruthy();
});

it('closes quick add on Cancel without saving', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  fireEvent.click(sheet.getByRole('button', { name: '5' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await getDatabase().expenses.count()).toBe(0);
});

it('goes from quick add to Settings › Categories without saving', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const quickAdd = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  fireEvent.click(quickAdd.getByRole('button', { name: '5' }));
  const choices = within(await quickAdd.findByRole('group', { name: 'Category' }));
  // It comes after the categories.
  expect((await choices.findAllByRole('button')).at(-1)!.getAttribute('aria-label')).toBe('Manage categories in Settings');
  fireEvent.click(choices.getByRole('button', { name: 'Manage categories in Settings' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByRole('heading', { name: 'Categories', level: 1 })).toBeTruthy();
  expect(window.location.pathname).toBe('/settings/categories');
  expect(await getDatabase().expenses.count()).toBe(0);
});

it('uses the phone keyboard for notes and returns to the amount keypad when Amount is tapped', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const ledger = await sheet.findByLabelText('Ledger');
  const amount = sheet.getByRole('button', { name: 'Amount: £0' });
  expect(amount.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const note = sheet.getByLabelText('Note') as HTMLInputElement;
  expect(note.readOnly).toBe(false);
  expect(note.inputMode).not.toBe('none');
  act(() => note.focus());
  expect(sheet.queryByRole('button', { name: 'Decimal point' })).toBeNull();
  expect(amount.querySelector('[aria-hidden="true"]')).toBeNull();
  fireEvent.change(note, { target: { value: 'Lunch' } });
  fireEvent.click(amount);
  expect(document.activeElement).not.toBe(note);
  expect(amount.querySelector('[aria-hidden="true"]')).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: '5' }));
  expect(sheet.getByRole('button', { name: 'Amount: £5' })).toBeTruthy();
  expect(note.value).toBe('Lunch');
});

it('uses the phone keyboard for payment names, keeps category tiles visible and resets them on a ledger change', async () => {
  render(<App />);
  await screen.findByRole('navigation', { name: 'Tabs' });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add recurring payment' }));
  const dialog = await screen.findByRole('dialog', { name: 'New payment' });
  const sheet = within(dialog);
  const name = sheet.getByLabelText('Name') as HTMLInputElement;
  expect(name.readOnly).toBe(false);
  expect(name.inputMode).not.toBe('none');
  expect(sheet.getByRole('radiogroup', { name: 'Type' }).compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Focusing Name hides the pad (keeping its space). The tap can finish on its backdrop.
  fireEvent.pointerDown(name, { pointerId: 1, button: 0 });
  act(() => name.focus());
  fireEvent.pointerUp(dialog, { pointerId: 1, button: 0 });
  fireEvent.click(dialog);
  fireEvent.animationEnd(dialog);
  expect(screen.getByRole('dialog', { name: 'New payment' })).toBe(dialog);
  expect(document.activeElement).toBe(name);
  expect(sheet.queryByRole('button', { name: 'Decimal point' })).toBeNull();
  fireEvent.change(name, { target: { value: 'Gym' } });
  fireEvent.keyDown(name, { key: 'Enter' });
  expect(document.activeElement).not.toBe(name);
  fireEvent.click(sheet.getByRole('button', { name: '5' }));
  // A subscription has no category to pick; a bill does.
  expect(sheet.queryByRole('group', { name: 'Category' })).toBeNull();
  fireEvent.click(sheet.getByRole('radio', { name: 'Bill' }));
  fireEvent.click(await sheet.findByRole('button', { name: 'Utilities' }));
  expect(sheet.getByRole('group', { name: 'Category' })).toBeTruthy();
  expect(sheet.queryByRole('group', { name: /Subcategory/ })).toBeNull();
  const life = (await getDatabase().ledgers.toArray()).find((l) => l.name === 'Giving')!;
  fireEvent.change(sheet.getByLabelText('Ledger'), { target: { value: life.id } });
  await waitFor(() => expect((sheet.getByRole('button', { name: 'Add Gym · £5.00 yearly' }) as HTMLButtonElement).disabled).toBe(true));
  expect(sheet.getByRole('group', { name: 'Category' }).querySelector('[aria-pressed="true"]')).toBeNull();

  // A deliberate backdrop tap still dismisses the sheet.
  fireEvent.pointerDown(dialog, { pointerId: 2, button: 0 });
  fireEvent.pointerUp(dialog, { pointerId: 2, button: 0 });
  fireEvent.click(dialog);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New payment' })).toBeNull());
});

it('shows payments and removed subcategories in Breakdown, drills into expenses and keeps the chosen view for the session', async () => {
  const db = getDatabase();
  const everyday = (await db.ledgers.toArray()).find((l) => l.name === 'Everyday')!;
  const entertainment = (await db.categories.toArray()).find((c) => c.name === 'Entertainment')!;
  const placement = (await db.ledgerCategories.where('ledgerId').equals(everyday.id).toArray()).find((lc) => lc.categoryId === entertainment.id)!;
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const sync = { ownerId: null, updatedAt: today.toISOString(), deletedAt: null };
  await db.subcategories.where('categoryId').equals(entertainment.id).modify({ archived: true });
  await db.subcategories.add({ id: 'old-cinema', categoryId: entertainment.id, name: 'Cinema', archived: true, sortOrder: 0, ...sync, deletedAt: sync.updatedAt });
  const common = { ledgerCategoryId: placement.id, note: null, every: 'month' as const, startDate: date, endDate: null, paused: true, ...sync };
  await db.recurring.bulkAdd([
    { ...common, id: 'netflix', name: 'Netflix', kind: 'subscription', amount: 9999 },
    { ...common, id: 'spotify', name: 'Spotify', kind: 'subscription', amount: 9999 },
    { ...common, id: 'pass', name: 'Cinema pass', kind: 'bill', amount: 9999 },
  ]);
  const spend = { ledgerCategoryId: placement.id, subcategoryId: null, date, ...sync };
  await db.expenses.bulkAdd([
    { ...spend, id: 'n', recurringId: 'netflix', note: 'Netflix', amount: 1099 },
    { ...spend, id: 's', recurringId: 'spotify', note: 'Spotify', amount: 1199 },
    { ...spend, id: 'p', recurringId: 'pass', note: 'Cinema pass', amount: 1699 },
    { ...spend, id: 'c', recurringId: null, subcategoryId: 'old-cinema', note: 'Night out', amount: 2400 },
    { ...spend, id: 'o', recurringId: null, note: 'Other', amount: 500 },
  ]);
  render(<App />);
  const openCategory = async () => {
    fireEvent.click(within(await screen.findByRole('list', { name: 'Categories' })).getByRole('button', { name: /Entertainment/ }));
    return within(await screen.findByRole('region', { name: 'Breakdown' }));
  };
  let breakdown = await openCategory();
  expect(breakdown.getByText('Cinema')).toBeTruthy();
  expect(breakdown.getAllByText('Subscription · every month')).toHaveLength(2);
  expect(breakdown.getByRole('button', { name: /Netflix.*£10.99/ })).toBeTruthy();
  fireEvent.click(breakdown.getByRole('radio', { name: 'Type' }));
  expect(breakdown.getByRole('button', { name: /Subscriptions.*Netflix, Spotify.*£22.98/ })).toBeTruthy();
  fireEvent.click(breakdown.getByRole('button', { name: /^Subscriptions/ }));
  const expenses = within(screen.getByRole('region', { name: 'Subscriptions' }));
  expect(expenses.getByRole('button', { name: /^Netflix/ })).toBeTruthy();
  expect(expenses.queryByRole('button', { name: /^Cinema pass/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All spending' }));
  expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Everyday' }));
  breakdown = await openCategory();
  expect(breakdown.getByRole('radio', { name: 'Type' }).getAttribute('aria-checked')).toBe('true');
});

it('closes quick add when the header is dragged down, without pressing Cancel', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add expense' });
  const header = within(dialog).getByRole('heading', { name: 'Add expense' });

  fireEvent.pointerDown(header, { pointerId: 1, clientY: 100 });
  fireEvent.pointerMove(dialog, { pointerId: 1, clientY: 104 });
  expect(dialog.style.transform).toBe('');
  fireEvent.pointerMove(dialog, { pointerId: 1, clientY: 400 });
  expect(dialog.style.transform).toBe('translateY(300px)');
  fireEvent.pointerUp(dialog, { pointerId: 1, clientY: 400 });

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('springs back when the drag is too short', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add expense' });
  Object.defineProperty(dialog, 'offsetHeight', { value: 760, configurable: true });
  const header = within(dialog).getByRole('heading', { name: 'Add expense' });

  // A slow 40px pull: too short and too slow to close.
  fireEvent.pointerDown(header, { pointerId: 1, clientY: 100 });
  for (const y of [110, 120, 130, 140]) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    fireEvent.pointerMove(dialog, { pointerId: 1, clientY: y });
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  fireEvent.pointerUp(dialog, { pointerId: 1, clientY: 140 });

  expect(dialog.style.transform).toBe('');
  expect(screen.getByRole('dialog', { name: 'Add expense' })).toBe(dialog);
});

it('has no Repeat in quick add, for any category, and never offers Subscriptions', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  fireEvent.click(sheet.getByRole('button', { name: '9' }));
  const save = sheet.getByRole('button', { name: /^Add £|^Add$/ });

  fireEvent.click(await sheet.findByRole('button', { name: /Dining/ }));
  expect(save.getAttribute('aria-label')).toBe('Add £9.00');
  // Dining's subcategories now fill the picker; the back chip shows the grid again.
  expect(sheet.getByRole('button', { name: 'Restaurants' })).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Change category (now Dining)' }));
  expect(sheet.queryByRole('button', { name: /Subscriptions/ })).toBeNull();
  fireEvent.click(sheet.getByRole('button', { name: /Utilities/ }));
  expect(sheet.queryByRole('button', { name: 'Repeat' })).toBeNull();
  expect(sheet.queryByLabelText('How often')).toBeNull();
  expect(save.getAttribute('aria-label')).toBe('Add £9.00');
});

it('adds a subscription from Recurring payments, every 6 months, into the ledger’s own Subscriptions', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  // No Subscriptions tile until there's a subscription.
  expect(screen.queryByRole('button', { name: /^Subscriptions/ })).toBeNull();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add recurring payment' }));

  const sheet = within(await screen.findByRole('dialog', { name: 'New payment' }));
  expect(sheet.getByRole('radio', { name: 'Subscription' }).getAttribute('aria-checked')).toBe('true');
  // A subscription has no category to pick: it goes in the ledger's Subscriptions.
  expect(sheet.queryByRole('group', { name: 'Category' })).toBeNull();
  expect(await sheet.findByText(/Goes in Everyday › Subscriptions/)).toBeTruthy();

  for (const key of ['1', '0', 'Decimal point', '9', '9']) fireEvent.click(sheet.getByRole('button', { name: key }));
  const save = sheet.getByRole('button', { name: /^Add/ }) as HTMLButtonElement;
  // It needs a name.
  expect(save.disabled).toBe(true);
  fireEvent.change(sheet.getByLabelText('Name'), { target: { value: 'Netflix' } });
  expect(save.getAttribute('aria-label')).toBe('Add Netflix · £10.99 monthly');
  expect(save.disabled).toBe(false);

  // Not monthly in a monthly ledger: a warning, but allowed.
  fireEvent.change(sheet.getByLabelText('How often'), { target: { value: '6-months' } });
  expect(sheet.getByText(/Everyday is monthly, so each payment counts in full/)).toBeTruthy();
  expect(save.getAttribute('aria-label')).toBe('Add Netflix · £10.99 every 6 months');

  await act(async () => {
    fireEvent.click(save);
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [rule] = await db.recurring.toArray();
  expect(rule).toMatchObject({ name: 'Netflix', kind: 'subscription', every: '6-months', amount: 1099 });
  const placement = (await db.ledgerCategories.get(rule!.ledgerCategoryId))!;
  expect(await db.categories.get(placement.categoryId)).toMatchObject({ name: 'Subscriptions', builtIn: 'subscriptions' });
  expect(await screen.findByText(/^Subscription · every 6 months/)).toBeTruthy();

  // Its first payment (today) is listed under its own name, in Subscriptions.
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  expect(await screen.findByText('Netflix')).toBeTruthy();
  expect(screen.getByText('Subscriptions · Repeats every 6 months')).toBeTruthy();
  // Home now has a Subscriptions tile.
  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  expect(await screen.findByRole('button', { name: /^Subscriptions/ })).toBeTruthy();
});

it('switches ledger from the home title and adds to that ledger by default', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Everyday' }));
  const switcher = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  expect((await switcher.findByRole('button', { name: /^Everyday/ })).getAttribute('aria-current')).toBe('true');
  fireEvent.click(await switcher.findByRole('button', { name: /^Giving/ }));

  expect(await screen.findByRole('heading', { name: 'Giving', level: 1 })).toBeTruthy();
  const year = new Date().getFullYear();
  expect(within(screen.getByRole('main')).getByText(String(year))).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'No budget yet' })).getByText('Spent')).toBeTruthy();
  expect(screen.getByText('No expenses yet this year')).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('ledger')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const ledger = (await sheet.findByLabelText('Ledger')) as HTMLSelectElement;
  expect(ledger.selectedOptions[0]!.textContent).toBe('Giving · Yearly');

  expect(await sheet.findByRole('button', { name: /Partner/ })).toBeTruthy();

  // Switching ledger in quick add starts the category choice again.
  const everydayOption = within(ledger).getByRole('option', { name: 'Everyday · Monthly' }) as HTMLOptionElement;
  fireEvent.change(ledger, { target: { value: everydayOption.value } });
  expect(await sheet.findByRole('button', { name: /Food on the go/ })).toBeTruthy();
  expect(sheet.queryByRole('button', { name: /Partner/ })).toBeNull();
});

it('opens Backup and restore from the Settings tab and checks a file before restoring', async () => {
  render(<App />);
  fireEvent.click(await within(await screen.findByRole('navigation', { name: 'Tabs' })).findByRole('button', { name: 'Settings' }));
  expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy();
  expect(tabs().getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByText('No backup yet')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Backup and restore/ }));
  expect(await screen.findByRole('heading', { name: 'Backup and restore', level: 1 })).toBeTruthy();
  expect(window.location.pathname).toBe('/settings/backup');
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

  // A file that isn't a backup changes nothing.
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(['hello'], 'notes.txt')] } });
  });
  expect((await screen.findByRole('alert')).textContent).toBe("This file isn't a Tally backup.");

  // A real backup is summarised and needs confirming.
  const db = getDatabase();
  const backup = await createBackup(db, new Date('2026-11-20T09:30:00Z'));
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(backup)], 'tally-backup.json')] } });
  });
  const confirm = within(await screen.findByRole('dialog', { name: 'Restore this backup?' }));
  expect(confirm.getByText('4 ledgers')).toBeTruthy();
  expect(confirm.getByText('0 expenses')).toBeTruthy();
  fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await db.ledgers.count()).toBe(4);

  // The back button returns to Settings, and the Home tab to home.
  fireEvent.click(screen.getByRole('button', { name: 'Settings', current: false }));
  expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  expect(await screen.findByRole('heading', { name: 'Everyday', level: 1 })).toBeTruthy();
});

it('sets a budget from home and shows what is left to spend', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'No budget yet' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Set budget' }));

  const sheet = within(await screen.findByRole('dialog', { name: 'Monthly budget' }));
  const save = sheet.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);

  const dining = sheet.getByLabelText('Dining budget') as HTMLInputElement;
  fireEvent.focus(dining);
  fireEvent.change(dining, { target: { value: '250' } });
  fireEvent.blur(dining);
  const groceries = sheet.getByLabelText('Groceries budget') as HTMLInputElement;
  fireEvent.focus(groceries);
  fireEvent.change(groceries, { target: { value: '150' } });
  fireEvent.blur(groceries);
  expect(dining.value).toBe('£250');
  expect(save.disabled).toBe(false);

  // The total is its own number: empty until set, or the categories added up with the switch on.
  const total = sheet.getByLabelText('Total budget') as HTMLInputElement;
  const addUp = sheet.getByRole('switch', { name: /Add up category budgets/ }) as HTMLInputElement;
  expect(total.value).toBe('');
  expect(addUp.checked).toBe(false);
  // The ring shows the categories with no total yet, and the sheet suggests using their sum.
  expect(sheet.getByRole('img', { name: 'Categories add up to £400, with no total' })).toBeTruthy();
  expect(sheet.getByRole('button', { name: 'Use £400' })).toBeTruthy();
  fireEvent.click(addUp);
  expect(total.value).toBe('£400');
  expect(sheet.getByRole('img', { name: /^100% of the total is in category budgets/ })).toBeTruthy();
  expect(sheet.queryByRole('button', { name: /£400$/ })).toBeNull();
  // Typing a total of your own turns the switch off.
  fireEvent.focus(total);
  fireEvent.change(total, { target: { value: '2,000' } });
  fireEvent.blur(total);
  expect(total.value).toBe('£2,000');
  expect(addUp.checked).toBe(false);
  expect(sheet.getByRole('img', { name: /^20% of the total is in category budgets/ })).toBeTruthy();
  expect(sheet.getByText("£1,600 of the total isn't in any category.")).toBeTruthy();
  expect(sheet.getByRole('button', { name: 'Lower to £400' })).toBeTruthy();
  // Over the total: the fix offered is to raise it.
  fireEvent.focus(total);
  fireEvent.change(total, { target: { value: '300' } });
  fireEvent.blur(total);
  fireEvent.click(sheet.getByRole('button', { name: 'Raise to £400' }));
  expect(total.value).toBe('£400');
  fireEvent.focus(total);
  fireEvent.change(total, { target: { value: '2000' } });
  fireEvent.blur(total);

  await act(async () => {
    fireEvent.click(save);
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const summary = await screen.findByRole('region', { name: /^Budget for/ });
  expect(within(summary).getByRole('img', { name: /0% of the budget spent; £2,000.00 left/ })).toBeTruthy();
  // Each tile keeps its own budget.
  expect(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: /Dining.*£250/ })).toBeTruthy();
  expect(within(summary).getByText('0% spent')).toBeTruthy();
  expect(within(summary).getByText('Spent')).toBeTruthy();
  expect(within(summary).getByText('Budget')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'No budget yet' })).toBeNull();
  expect(within(summary).queryByRole('button')).toBeNull();
  fireEvent.click(within(screen.getByRole('heading', { name: 'Everyday', level: 1 }).closest('header')!).getByRole('button', { name: 'Edit budget' }));
  expect(await screen.findByRole('dialog', { name: 'Monthly budget' })).toBeTruthy();
});

it('offers Undo after adding an expense', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  for (const key of ['4', '2']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Groceries/ }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Add £42.00' }));
  });

  const toast = await screen.findByRole('status');
  expect(toast.textContent).toContain('£42.00 added to Groceries');
  await act(async () => {
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
  });
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  expect(await screen.findByText('No expenses yet this month')).toBeTruthy();
  const saved = await getDatabase().expenses.toArray();
  expect(saved).toHaveLength(1);
  expect(saved[0]!.deletedAt).not.toBeNull();
});

it('shows category tiles and goes back to earlier months', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const previous = screen.getByRole('button', { name: 'Previous month' }) as HTMLButtonElement;
  const next = screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement;
  // Nothing earlier yet, and no months after this one.
  expect(previous.disabled).toBe(true);
  expect(next.disabled).toBe(true);

  // An expense last month lets the arrows go back to it.
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const dining = (await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray()).find(
    (lc) => lc.sortOrder === 1,
  )!;
  const today = new Date();
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 15);
  const date = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}-15`;
  await act(async () => {
    await db.expenses.add({
      id: 'last-month',
      ledgerCategoryId: dining.id,
      subcategoryId: null,
      amount: 2500,
      date,
      note: 'Dinner out',
      recurringId: null,
      ownerId: null,
      updatedAt: today.toISOString(),
      deletedAt: null,
    });
  });
  await waitFor(() => expect((screen.getByRole('button', { name: 'Previous month' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));

  const monthName = lastMonth.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  expect(await screen.findByText(monthName)).toBeTruthy();
  expect(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: /Dining.*£25\.00/ })).toBeTruthy();
  expect(screen.getByText(`Spent in ${monthName.split(' ')[0]}`)).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'No budget yet' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^(Set|Edit) budget$/ })).toBeNull();

  // iOS may reload the app when it comes back from the background: the month stays.
  cleanup();
  render(<App />);
  expect(await screen.findByText(monthName)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByText('No expenses yet this month')).toBeTruthy();
});

it('jumps straight to an earlier month with the month picker', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const dining = (await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray()).find(
    (lc) => lc.sortOrder === 1,
  )!;
  const today = new Date();
  const earlier = new Date(today.getFullYear(), today.getMonth() - 6, 15);
  const date = `${earlier.getFullYear()}-${String(earlier.getMonth() + 1).padStart(2, '0')}-15`;
  await act(async () => {
    await db.expenses.add({
      id: 'six-months-ago',
      ledgerCategoryId: dining.id,
      subcategoryId: null,
      amount: 4000,
      date,
      note: null,
      recurringId: null,
      ownerId: null,
      updatedAt: today.toISOString(),
      deletedAt: null,
    });
  });
  await waitFor(() => expect((screen.getByRole('button', { name: 'Previous month' }) as HTMLButtonElement).disabled).toBe(false));

  const thisMonth = today.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  fireEvent.click(screen.getByRole('button', { name: thisMonth }));
  const picker = within(await screen.findByRole('dialog', { name: 'Choose month' }));
  // Months after this one can't be picked; this one is marked.
  expect((picker.getByRole('button', { name: thisMonth }) as HTMLButtonElement).getAttribute('aria-current')).toBe('date');
  if (today.getMonth() < 11) {
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
    expect((picker.getByRole('button', { name: next }) as HTMLButtonElement).disabled).toBe(true);
  }
  if (earlier.getFullYear() < today.getFullYear()) fireEvent.click(picker.getByRole('button', { name: 'Previous year' }));
  const earlierMonth = earlier.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  fireEvent.click(picker.getByRole('button', { name: earlierMonth }));

  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Choose month' })).toBeNull());
  expect(await screen.findByRole('button', { name: earlierMonth })).toBeTruthy();
  expect(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: /Dining.*£40\.00/ })).toBeTruthy();
});

it('edits an expense from its row in Transactions, then deletes it with Undo', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  let sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  for (const key of ['1', '2']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Dining/ }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Add £12.00' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));

  // Tap the row to edit: everything comes back filled in.
  fireEvent.click(await screen.findByRole('button', { name: /^Dining.*£12\.00$/ }));
  sheet = within(await screen.findByRole('dialog', { name: 'Edit expense' }));
  expect(sheet.getByLabelText('Amount: £12')).toBeTruthy();
  expect(sheet.queryByRole('button', { name: 'Repeat' })).toBeNull();
  fireEvent.click(sheet.getByRole('button', { name: 'Delete' }));
  fireEvent.click(sheet.getByRole('button', { name: '5' }));
  fireEvent.click(await sheet.findByRole('button', { name: 'Restaurants' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Save £15.00' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [saved] = await getDatabase().expenses.toArray();
  expect(saved).toMatchObject({ amount: 1500, deletedAt: null });

  // Delete it, then bring it back.
  fireEvent.click(await screen.findByRole('button', { name: /^Dining.*Restaurants.*£15\.00$/ }));
  sheet = within(await screen.findByRole('dialog', { name: 'Edit expense' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Delete expense' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const toast = await screen.findByRole('status');
  expect(toast.textContent).toContain('£15.00 expense deleted');
  expect(await screen.findByText(/^No expenses in .* with these filters\.$/)).toBeTruthy();
  await act(async () => {
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByRole('button', { name: /^Dining.*Restaurants.*£15\.00$/ })).toBeTruthy();
});

it('opens a category from its tile, changes month there, and goes back to the same month at home', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray();
  const dining = lcs.find((lc) => lc.sortOrder === 1)!;
  const cafes = (await db.subcategories.where('categoryId').equals(dining.categoryId).toArray()).find((s) => s.name === 'Cafés')!;
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 12);
  const base = { ledgerCategoryId: dining.id, recurringId: null, ownerId: null, updatedAt: today.toISOString(), deletedAt: null };
  await act(async () => {
    await db.expenses.bulkAdd([
      { ...base, id: 'e1', subcategoryId: cafes.id, amount: 450, date: iso(today), note: 'Flat white' },
      { ...base, id: 'e2', subcategoryId: null, amount: 3000, date: iso(today), note: 'Dinner' },
      { ...base, id: 'e3', subcategoryId: cafes.id, amount: 1200, date: iso(lastMonth), note: 'Brunch' },
    ]);
  });

  // Look at last month on home, then open Dining from there.
  await waitFor(() => expect((screen.getByRole('button', { name: 'Previous month' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  const lastMonthName = lastMonth.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  expect(await screen.findByText(lastMonthName)).toBeTruthy();
  fireEvent.click(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: /Dining/ }));

  expect(await screen.findByRole('heading', { name: 'Dining', level: 1 })).toBeTruthy();
  expect(screen.getByText(lastMonthName)).toBeTruthy();
  expect(screen.getByText('Cafés · Brunch')).toBeTruthy();
  expect(window.location.pathname).toBe(`/category/${dining.id}`);

  // Forward to this month: the split and the list follow.
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByText('Spent this month')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: /^Spent in/ })).getByText('£34.50')).toBeTruthy();
  expect(screen.getByText('Cafés · Flat white')).toBeTruthy();
  const split = screen.getByRole('region', { name: 'Breakdown' });
  expect(within(split).getByText('Cafés')).toBeTruthy();
  expect(within(split).getByText('No subcategory')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Last 6 months' })).toBeTruthy();

  // Back: home is still on last month.
  fireEvent.click(screen.getByRole('button', { name: 'Everyday' }));
  expect(await screen.findByText(lastMonthName)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Everyday', level: 1 })).toBeTruthy();
});

it('manages a recurring payment from Settings: pause, resume, edit and delete', async () => {
  const db = getDatabase();
  render(<App />);
  // Add a monthly bill from Settings › Recurring payments.
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add recurring payment' }));
  let sheet = within(await screen.findByRole('dialog', { name: 'New payment' }));
  fireEvent.click(sheet.getByRole('radio', { name: 'Bill' }));
  for (const key of ['5', '0']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Utilities/ }));
  fireEvent.change(sheet.getByLabelText('Name'), { target: { value: 'Internet' } });
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Add Internet · £50.00 monthly' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByRole('heading', { name: 'Recurring payments', level: 1 })).toBeTruthy();
  await waitFor(() =>
    expect(within(screen.getByRole('region', { name: 'What goes out' })).getByText('£50.00')).toBeTruthy(),
  );

  // Pause and resume in the details sheet.
  fireEvent.click(await screen.findByRole('button', { name: /Internet/ }));
  sheet = within(await screen.findByRole('dialog', { name: 'Internet' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Pause' }));
  });
  expect(await sheet.findByRole('button', { name: 'Resume' })).toBeTruthy();
  expect(sheet.getByText('Paused')).toBeTruthy();
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Resume' }));
  });

  // Edit: the amount changes from the next payment.
  // Wait until Resume has finished: the buttons are disabled while it runs.
  expect(await sheet.findByRole('button', { name: 'Pause' })).toBeTruthy();
  await waitFor(() => expect((sheet.getByRole('button', { name: 'Edit' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(sheet.getByRole('button', { name: 'Edit' }));
  const editor = within(await screen.findByRole('dialog', { name: 'Edit bill' }));
  fireEvent.click(editor.getByRole('button', { name: 'Delete' }));
  fireEvent.click(editor.getByRole('button', { name: '5' }));
  const saveButton = editor.getByRole('button', { name: 'Save £55.00' }) as HTMLButtonElement;
  // Save turns on once the ledger's categories have loaded.
  await waitFor(() => expect(saveButton.disabled).toBe(false));
  await act(async () => {
    fireEvent.click(saveButton);
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [rule] = await db.recurring.toArray();
  expect(rule!.amount).toBe(5500);
  expect((await db.expenses.toArray()).map((e) => e.amount)).toEqual([5000]);

  // Delete: the schedule goes, the payment already made stays, and Undo brings it back.
  fireEvent.click(await screen.findByRole('button', { name: /Internet/ }));
  sheet = within(await screen.findByRole('dialog', { name: 'Internet' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Delete' }));
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Internet deleted'));
  expect(await screen.findByText(/No recurring payments yet/)).toBeTruthy();
  expect((await db.expenses.toArray()).filter((e) => e.deletedAt === null)).toHaveLength(1);
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByRole('button', { name: /Internet/ })).toBeTruthy();
});

it('shows Transactions for the home ledger, and filters by ledger and category', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const ledgers = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.toArray();
  const categories = await db.categories.toArray();
  const lcOf = (ledgerName: string, categoryName: string) =>
    lcs.find(
      (lc) =>
        lc.ledgerId === ledgers.find((l) => l.name === ledgerName)!.id &&
        lc.categoryId === categories.find((c) => c.name === categoryName)!.id,
    )!.id;
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const base = { subcategoryId: null, date, recurringId: null, ownerId: null, updatedAt: today.toISOString(), deletedAt: null };
  await act(async () => {
    await db.expenses.bulkAdd([
      { ...base, id: 'h1', ledgerCategoryId: lcOf('Everyday', 'Transport'), amount: 300, note: 'Bus' },
      { ...base, id: 'h2', ledgerCategoryId: lcOf('Travel', 'Transport'), amount: 4500, note: 'Train to Leeds' },
      { ...base, id: 'h3', ledgerCategoryId: lcOf('Everyday', 'Dining'), amount: 2000, note: 'Dinner' },
    ]);
  });

  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  expect(await screen.findByRole('heading', { name: 'Transactions', level: 1 })).toBeTruthy();
  expect(tabs().getByRole('button', { name: 'Transactions' }).getAttribute('aria-current')).toBe('page');
  expect(await screen.findByText('2 expenses · £23.00')).toBeTruthy();
  expect(screen.queryByText('Train to Leeds')).toBeNull();

  // All ledgers: the Travel expense joins, and rows say their ledger.
  fireEvent.change(screen.getByLabelText('Ledger'), { target: { value: '' } });
  expect(await screen.findByText('3 expenses · £68.00 · 2 ledgers')).toBeTruthy();
  expect(screen.getByText('Train to Leeds · Travel')).toBeTruthy();

  // Transport, in any ledger.
  const transportId = categories.find((c) => c.name === 'Transport')!.id;
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: transportId } });
  expect(await screen.findByText('2 expenses · £48.00 · 2 ledgers')).toBeTruthy();
  expect(screen.queryByText('Dinner')).toBeNull();

  // Leaving and coming back keeps the filters.
  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  fireEvent.click(await within(await screen.findByRole('navigation', { name: 'Tabs' })).findByRole('button', { name: 'Transactions' }));
  expect(await screen.findByText('2 expenses · £48.00 · 2 ledgers')).toBeTruthy();
});

it('shows Reports for the home ledger, all ledgers, a yearly ledger, and opens a category from it', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const ledgers = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.toArray();
  const categories = await db.categories.toArray();
  const lcOf = (ledgerName: string, categoryName: string) =>
    lcs.find(
      (lc) =>
        lc.ledgerId === ledgers.find((l) => l.name === ledgerName)!.id &&
        lc.categoryId === categories.find((c) => c.name === categoryName)!.id,
    )!.id;
  const today = new Date();
  const year = String(today.getFullYear());
  const date = `${year}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const base = { subcategoryId: null, date, recurringId: null, ownerId: null, updatedAt: today.toISOString(), deletedAt: null };
  const budget = { ownerId: null, updatedAt: today.toISOString(), deletedAt: null };
  await act(async () => {
    await db.expenses.bulkAdd([
      { ...base, id: 'r1', ledgerCategoryId: lcOf('Everyday', 'Dining'), amount: 2000, note: 'Dinner' },
      { ...base, id: 'r2', ledgerCategoryId: lcOf('Shopping', 'Clothes'), amount: 6400, note: 'Jacket' },
    ]);
    await db.budgets.bulkAdd([
      { ...budget, id: 'b1', ledgerCategoryId: lcOf('Everyday', 'Dining'), startsFrom: `${year}-01`, amount: 20000 },
      { ...budget, id: 'b2', ledgerCategoryId: lcOf('Shopping', 'Clothes'), startsFrom: year, amount: 80000 },
    ]);
    // Shopping's total adds up its category budgets.
    const shopping = (await db.ledgers.toArray()).find((l) => l.name === 'Shopping')!;
    await db.ledgerBudgets.add({ ...budget, id: 't1', ledgerId: shopping.id, startsFrom: year, amount: 0, auto: true });
  });

  fireEvent.click(tabs().getByRole('button', { name: 'Reports' }));
  expect(await screen.findByRole('heading', { name: 'Reports', level: 1 })).toBeTruthy();
  expect(tabs().getByRole('button', { name: 'Reports' }).getAttribute('aria-current')).toBe('page');
  const summary = () => within(screen.getByRole('region', { name: 'The year so far' }));
  expect(await screen.findByText(`Spent in ${year} so far`)).toBeTruthy();
  expect(summary().getByText('£20.00')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Month by month' })).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Next year' }) as HTMLButtonElement).disabled).toBe(true);

  // All ledgers, then Shopping from its row: a yearly ledger against its yearly budget.
  fireEvent.change(screen.getByLabelText('Ledger'), { target: { value: '' } });
  expect(await screen.findByText(`Spent in ${year} so far, all ledgers`)).toBeTruthy();
  expect(summary().getByText('£84.00')).toBeTruthy();
  // Your budgets lists each ledger with a total; Everyday has category budgets but no total.
  const overview = within(screen.getByRole('region', { name: 'Your budgets' }));
  expect(overview.getByRole('button', { name: /^Shopping, (On track|Watch), £64\.00 of £800\.00\. Open$/ })).toBeTruthy();
  expect(overview.getByText(/No budget: Everyday, Giving, Travel\./)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Shopping, £64\.00/ }));
  expect(await screen.findByText(`Used of the ${year} budget`)).toBeTruthy();
  expect(summary().getByText(`£736.00 left for ${year}`)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Running total' })).toBeTruthy();

  // A category opens its detail for the year, and Back returns to the same report.
  fireEvent.click(screen.getByRole('button', { name: /^Clothes/ }));
  expect(await screen.findByRole('heading', { name: 'Clothes', level: 1 })).toBeTruthy();
  expect(tabs().getByRole('button', { name: 'Reports' }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Reports' }));
  expect(await screen.findByText(`Used of the ${year} budget`)).toBeTruthy();
});

it('lists a category\'s latest 5 expenses and opens the rest in Transactions', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray();
  const dining = lcs.find((lc) => lc.sortOrder === 1)!;
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const base = { ledgerCategoryId: dining.id, subcategoryId: null, date, recurringId: null, ownerId: null, deletedAt: null };
  await act(async () => {
    await db.expenses.bulkAdd(
      [1, 2, 3, 4, 5, 6].map((n) => ({ ...base, id: `d${n}`, amount: 100 * n, note: `Meal ${n}`, updatedAt: `2026-01-01T00:00:0${n}Z` })),
    );
  });

  fireEvent.click(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: /Dining/ }));
  expect(await screen.findByRole('heading', { name: 'Recent' })).toBeTruthy();
  // Newest first: the first one added is the one left out.
  expect(screen.getByText('Meal 6')).toBeTruthy();
  expect(screen.queryByText('Meal 1')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /See all 6 in Transactions/ }));
  expect(await screen.findByRole('heading', { name: 'Transactions', level: 1 })).toBeTruthy();
  expect(await screen.findByText('6 expenses · £21.00')).toBeTruthy();
  expect(screen.getByText('Meal 1')).toBeTruthy();
  expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe(dining.categoryId);
});

it('switches Appearance and exports every expense as CSV from Settings', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray();
  const dining = lcs.find((lc) => lc.sortOrder === 1)!;
  const now = new Date().toISOString();
  await act(async () => {
    await db.expenses.add({
      id: 'x1',
      ledgerCategoryId: dining.id,
      subcategoryId: null,
      amount: 1250,
      date: '2026-03-14',
      note: 'Pizza, with friends',
      recurringId: null,
      ownerId: null,
      updatedAt: now,
      deletedAt: null,
    });
  });

  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  expect(await screen.findByText('1 expense, March 2026')).toBeTruthy();

  // Appearance applies at once and is remembered on this device; System forgets the choice.
  const appearance = within(screen.getByRole('group', { name: 'Appearance' }));
  expect(appearance.getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(appearance.getByRole('button', { name: 'Dark' }));
  expect(document.documentElement.dataset['theme']).toBe('dark');
  expect(localStorage.getItem('tally.theme')).toBe('dark');
  expect(appearance.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(appearance.getByRole('button', { name: 'System' }));
  expect(localStorage.getItem('tally.theme')).toBeNull();

  // Export: without a share sheet (plain HTTP), the file downloads.
  const files: Blob[] = [];
  const createObjectURL = vi.fn((file: Blob) => {
    files.push(file);
    return 'blob:tally-test';
  });
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: /Export \(CSV\)/ }));
  await waitFor(() => expect(files).toHaveLength(1));
  const file = files[0] as File;
  expect(file.name).toMatch(/^tally-expenses-\d{4}-\d{2}-\d{2}\.csv$/);
  expect((await file.text()).replace(/^\uFEFF/, '').split('\r\n')).toEqual([
    'Date,Ledger,Category,Subcategory,Amount,Note,Payment,Repeats',
    '2026-03-14,Everyday,Dining,,12.50,"Pizza, with friends",,',
    '',
  ]);
  click.mockRestore();
});

it('edits the shared categories from Settings: rename, subcategories with Undo, archive, and a new one', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const dining = (await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray()).find((lc) => lc.sortOrder === 1)!;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await act(async () => {
    await db.expenses.add({
      id: 'd1',
      ledgerCategoryId: dining.id,
      subcategoryId: null,
      amount: 1200,
      date,
      note: null,
      recurringId: null,
      ownerId: null,
      updatedAt: now.toISOString(),
      deletedAt: null,
    });
  });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Categories/ }));
  expect(await screen.findByRole('heading', { name: 'Categories', level: 1 })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /^Dining/ }));

  // Rename: saved when the field is left.
  const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
  await waitFor(() => expect(name.value).toBe('Dining'));
  fireEvent.change(name, { target: { value: 'Eating out' } });
  await act(async () => {
    fireEvent.blur(name);
  });
  await waitFor(async () => expect((await db.categories.toArray()).some((c) => c.name === 'Eating out')).toBe(true));

  // Add a subcategory, then remove one and bring it back with Undo.
  fireEvent.change(screen.getByLabelText('New subcategory'), { target: { value: 'Brunch spots' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  });
  expect(await screen.findByLabelText('Name of Brunch spots')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Remove Cafés' }));
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Cafés removed'));
  await waitFor(() => expect(screen.queryByLabelText('Name of Cafés')).toBeNull());
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByLabelText('Name of Cafés')).toBeTruthy();

  // With spending, Delete is there but greyed out.
  expect((screen.getByRole('button', { name: 'Delete Eating out' }) as HTMLButtonElement).disabled).toBe(true);

  // Archive: back to the list, under Archived, with Undo.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Archive Eating out' }));
  });
  expect(await screen.findByRole('heading', { name: 'Archived' })).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Archived' })).getByText('Eating out')).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Eating out archived'));
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull());

  // A new category opens its editor, ready for subcategories.
  fireEvent.click(screen.getByRole('button', { name: 'New category' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'New category' }));
  fireEvent.change(sheet.getByLabelText('Name'), { target: { value: 'Pets' } });
  expect((await sheet.findByRole('button', { name: /Everyday/ })).getAttribute('aria-pressed')).toBe('true');
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Add category' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Pets'));
  // It went into the ledger on home, chosen to start with.
  expect(await screen.findByText('Everyday', { selector: 'span' })).toBeTruthy();
  expect(window.location.pathname).toMatch(/^\/settings\/categories\/.+/);

  // Never used, so it can be deleted, with Undo; Dining (with spending) offered only Archive.
  await act(async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Pets' }));
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Pets deleted'));
  await waitFor(() => expect(screen.queryByText('Pets')).toBeNull());
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByText('Pets')).toBeTruthy();
});

it('manages ledgers from Settings: rename, categories with Undo, archive and delete', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Ledgers/ }));
  expect(await screen.findByRole('heading', { name: 'Ledgers', level: 1 })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /^Giving/ }));

  // Rename, saved when the field is left.
  const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
  await waitFor(() => expect(name.value).toBe('Giving'));
  fireEvent.change(name, { target: { value: 'Giving admin' } });
  await act(async () => {
    fireEvent.blur(name);
  });
  await waitFor(async () => expect((await db.ledgers.toArray()).some((l) => l.name === 'Giving admin')).toBe(true));

  // Take Charity out, with Undo; add Dining from the shared list.
  const takeOutCharity = await screen.findByRole('button', { name: 'Take Charity out of Giving admin' });
  await act(async () => {
    fireEvent.click(takeOutCharity);
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Charity taken out of Giving admin'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Take Charity out of Giving admin' })).toBeNull());
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByRole('button', { name: 'Take Charity out of Giving admin' })).toBeTruthy();
  const dining = (await db.categories.toArray()).find((c) => c.name === 'Dining')!;
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Add a category'), { target: { value: dining.id } });
  });
  expect(await screen.findByRole('button', { name: 'Take Dining out of Giving admin' })).toBeTruthy();

  // Never used, so both Archive and Delete work; Archive goes back to the list with Undo.
  expect((screen.getByRole('button', { name: 'Delete Giving admin' }) as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Archive Giving admin' }));
  });
  expect(await screen.findByRole('heading', { name: 'Archived' })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Giving admin archived'));
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull());

  // Delete Travel (never used), then Undo brings it back.
  fireEvent.click(screen.getByRole('button', { name: /^Travel/ }));
  const deleteTravel = await screen.findByRole('button', { name: 'Delete Travel' });
  await act(async () => {
    fireEvent.click(deleteTravel);
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Travel deleted'));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Travel/ })).toBeNull());
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByRole('button', { name: /^Travel/ })).toBeTruthy();
});

it('saves switcher ticks immediately and returns to the ledger list on Done', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Everyday' }));
  const switcher = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  const edit = switcher.getByRole('button', { name: 'Edit' });
  await waitFor(() => expect((edit as HTMLButtonElement).disabled).toBe(false));
  expect(switcher.getByRole('button', { name: /^Everyday\s*Monthly/ })).toBeTruthy();
  expect(switcher.getByRole('button', { name: /^Giving\s*Yearly/ })).toBeTruthy();
  fireEvent.click(edit);
  const visibleList = within(switcher.getByRole('region', { name: 'In the switcher' }));
  fireEvent.keyDown(visibleList.getByRole('button', { name: 'Move Giving' }), { key: 'ArrowUp' });
  await waitFor(async () => {
    const names = (await getDatabase().ledgers.orderBy('sortOrder').toArray()).map((ledger) => ledger.name);
    expect(names.slice(0, 2)).toEqual(['Giving', 'Everyday']);
  });
  for (const name of ['Giving', 'Shopping', 'Travel']) {
    const tick = await switcher.findByRole('checkbox', { name: `${name}, Yearly`, checked: true });
    await waitFor(() => expect((tick as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tick);
    expect(await switcher.findByRole('checkbox', { name: `${name}, Yearly`, checked: false })).toBeTruthy();
  }
  expect((switcher.getByRole('checkbox', { name: 'Everyday, Monthly' }) as HTMLButtonElement).disabled).toBe(true);
  expect((await getDatabase().ledgers.toArray()).filter((l) => l.hidden)).toHaveLength(3);
  fireEvent.click(switcher.getByRole('button', { name: 'Done' }));

  expect(switcher.getByRole('button', { name: 'Edit' })).toBeTruthy();
  const more = switcher.getByRole('button', { name: /^More ledgers/ });
  expect(switcher.queryByRole('button', { name: /^Giving/ })).toBeNull();
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(more.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(switcher.getByRole('button', { name: /^Giving\s*Yearly/ }));
  expect(await screen.findByRole('heading', { name: 'Giving', level: 1 })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Hiding changes only the switcher: quick add and the budget sheet still open.
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const add = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const ledger = (await add.findByLabelText('Ledger')) as HTMLSelectElement;
  expect(ledger.selectedOptions[0]!.textContent).toBe('Giving · Yearly');
  fireEvent.click(add.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Set budget' }));
  expect(await screen.findByRole('dialog', { name: /budget/i })).toBeTruthy();
});

it('reorders ledgers in Settings and changes which ledgers appear in the Home switcher', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const db = getDatabase();
  const ledgers = await db.ledgers.orderBy('sortOrder').toArray();
  const travel = ledgers.find((l) => l.name === 'Travel')!;
  const life = ledgers.find((l) => l.name === 'Giving')!;
  const shopping = ledgers.find((l) => l.name === 'Shopping')!;
  await act(async () => {
    await db.ledgers.update(travel.id, { hidden: true });
    await db.ledgers.update(life.id, { hidden: true });
    await db.ledgers.update(shopping.id, { archived: true });
  });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Ledgers/ }));
  const shown = within(await screen.findByRole('region', { name: 'In the switcher' }));
  expect(shown.getByRole('button', { name: /^Everyday/ })).toBeTruthy();
  expect((shown.getByRole('checkbox', { name: 'Show Everyday in the switcher', checked: true }) as HTMLButtonElement).disabled).toBe(true);
  const hidden = within(screen.getByRole('region', { name: 'Under More ledgers' }));
  expect(hidden.getByRole('button', { name: /^Giving/ })).toBeTruthy();
  expect(hidden.getByRole('button', { name: /^Travel/ })).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Archived' })).getByRole('button', { name: /^Shopping/ })).toBeTruthy();
  fireEvent.keyDown(hidden.getByRole('button', { name: 'Move Travel' }), { key: 'ArrowUp' });
  await waitFor(async () => {
    const saved = await db.ledgers.orderBy('sortOrder').toArray();
    expect(saved.filter((l) => !l.archived && l.hidden).map((l) => l.name)).toEqual(['Travel', 'Giving']);
    expect(saved.find((l) => l.name === 'Everyday')!.hidden).toBe(false);
  });
  fireEvent.click(hidden.getByRole('checkbox', { name: 'Show Giving in the switcher', checked: false }));
  expect(await shown.findByRole('checkbox', { name: 'Show Giving in the switcher', checked: true })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Home' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Everyday' }));
  const switcher = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  expect(await switcher.findByRole('button', { name: /^Giving\s*Yearly/ })).toBeTruthy();
  expect(switcher.queryByRole('button', { name: /^Travel/ })).toBeNull();
});

it('opens Move from a category row, keeps history by default, and restores the move with Undo', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const db = getDatabase();
  const life = (await db.ledgers.toArray()).find((l) => l.name === 'Giving')!;
  const gifts = (await db.categories.toArray()).find((c) => c.name === 'Partner')!;
  const source = (await db.ledgerCategories.where('ledgerId').equals(life.id).toArray()).find((lc) => lc.categoryId === gifts.id)!;
  const sample = { id: 'sample-move-expense', ledgerCategoryId: source.id, subcategoryId: null, amount: 2400, date: '2025-02-12', note: 'Sample gift', recurringId: null, ownerId: null, updatedAt: new Date().toISOString(), deletedAt: null };
  await act(async () => { await db.expenses.add(sample); });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Ledgers/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Giving/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move Partner to another ledger' }));
  const dialog = await screen.findByRole('dialog', { name: 'Move Partner' });
  const sheet = within(dialog);
  const leave = await sheet.findByRole('radio', { name: /^Leave them in Giving/ });
  expect(leave.getAttribute('aria-checked')).toBe('true');
  expect(sheet.getByText('Its 1 past expense (£24.00)')).toBeTruthy();
  expect(sheet.getByRole('radio', { name: /^Everyday/ }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((await db.ledgerCategories.get(source.id))!.archived).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Move Partner to another ledger' }));
  const reopened = within(await screen.findByRole('dialog', { name: 'Move Partner' }));
  const move = await reopened.findByRole('button', { name: 'Move to Everyday' });
  await act(async () => { fireEvent.click(move); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Move Partner to another ledger' })).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Partner moved to Everyday');
  expect(await db.expenses.get(sample.id)).toEqual(sample);
  await act(async () => { fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' })); });
  expect(await screen.findByRole('button', { name: 'Move Partner to another ledger' })).toBeTruthy();
  expect((await db.ledgerCategories.get(source.id))!.archived).toBe(false);
});

it('moves past expenses to an existing destination category through the sheet', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const db = getDatabase();
  const ledgers = await db.ledgers.toArray();
  const everyday = ledgers.find((l) => l.name === 'Everyday')!;
  const travel = ledgers.find((l) => l.name === 'Travel')!;
  const transport = (await db.categories.toArray()).find((c) => c.name === 'Transport')!;
  const placements = await db.ledgerCategories.where('categoryId').equals(transport.id).toArray();
  const source = placements.find((lc) => lc.ledgerId === everyday.id)!;
  const destination = placements.find((lc) => lc.ledgerId === travel.id)!;
  await act(async () => { await db.expenses.add({ id: 'sample-transport', ledgerCategoryId: source.id, subcategoryId: null, amount: 600, date: '2025-06-12', note: null, recurringId: null, ownerId: null, updatedAt: new Date().toISOString(), deletedAt: null }); });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Ledgers/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Everyday/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move Transport to another ledger' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Move Transport' }));
  fireEvent.click(await sheet.findByRole('radio', { name: /^Travel/ }));
  expect(sheet.getByText('Travel already has Transport. Its spending will be combined there.')).toBeTruthy();
  fireEvent.click(sheet.getByRole('radio', { name: /^Move them to Travel too/ }));
  await act(async () => { fireEvent.click(sheet.getByRole('button', { name: 'Move to Travel' })); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((await db.expenses.get('sample-transport'))!.ledgerCategoryId).toBe(destination.id);
  expect(screen.getByRole('status').textContent).toContain('Transport moved to Travel');
});


it('keeps Edit budget available after Not now and reopening home', async () => {
  const { unmount } = render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(screen.queryByRole('heading', { name: 'No budget yet' })).toBeNull();
  unmount();
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit budget' }));
  expect(await screen.findByRole('dialog', { name: 'Monthly budget' })).toBeTruthy();
  // Don't leave a prompt dismissal behind for another test.
  const ledger = (await getDatabase().ledgers.orderBy('sortOrder').toArray())[0]!;
  window.localStorage.removeItem(`tally.budgetPromptHidden.${ledger.id}`);
});

it('saves Home layout order and uses it in quick add', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit layout' }));
  const list = within(screen.getByRole('list', { name: 'Categories' }));
  const before = list.getAllByRole('listitem').map((item) => item.textContent);
  await act(async () => { fireEvent.keyDown(list.getByRole('button', { name: 'Move Utilities' }), { key: 'ArrowRight' }); });
  await waitFor(() => expect(list.getAllByRole('listitem')[1]!.textContent).toBe(before[0]));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const choices = await sheet.findByRole('group', { name: 'Category' });
  expect((await within(choices).findAllByRole('button')).map((button) => button.textContent).slice(0, 2)).toEqual(['Dining', 'Utilities']);
});

it('shows Welcome on a new device and sets up the starter ledgers only when chosen', async () => {
  const db = getDatabase();
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  render(<App />);

  expect(await screen.findByRole('heading', { name: 'Welcome to Tally', level: 1 })).toBeTruthy();
  expect(screen.queryByRole('navigation', { name: 'Tabs' })).toBeNull();
  expect(await db.ledgers.count()).toBe(0);

  // Tapping a choice only selects it; Get started goes ahead.
  const starters = screen.getByRole('radio', { name: /Use starter ledgers/ });
  expect(starters.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByRole('radio', { name: /Start empty/ }));
  expect(screen.getByRole('radio', { name: /Start empty/ }).getAttribute('aria-checked')).toBe('true');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(starters);
  expect(await db.ledgers.count()).toBe(0);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
  });
  expect(await screen.findByRole('heading', { name: 'Everyday', level: 1 })).toBeTruthy();
  expect(await db.ledgers.count()).toBe(4);
});

it('starts empty with the New ledger sheet, and restores a backup from Welcome', async () => {
  const db = getDatabase();
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
  render(<App />);

  fireEvent.click(await screen.findByRole('radio', { name: /Start empty/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'New ledger' }));
  fireEvent.click(await sheet.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Welcome to Tally', level: 1 })).toBeTruthy();

  fireEvent.click(screen.getByRole('radio', { name: /Restore a backup/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
  expect(await screen.findByRole('heading', { name: 'Backup and restore', level: 1 })).toBeTruthy();
  // Nothing to back up yet; only restoring is offered.
  expect(screen.queryByRole('button', { name: /Back up now/ })).toBeNull();
  expect(screen.getByRole('button', { name: /Restore from a backup/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Welcome' }));
  expect(await screen.findByRole('heading', { name: 'Welcome to Tally', level: 1 })).toBeTruthy();
});

it('erases all data from Settings after showing what goes, then shows Welcome', async () => {
  window.localStorage.setItem('tally.budgetPromptHidden.some-ledger', '1');
  window.localStorage.setItem('tally.theme', 'dark');
  render(<App />);
  await screen.findByRole('navigation', { name: 'Tabs' });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Erase all data/ }));

  const sheet = within(await screen.findByRole('dialog', { name: 'Erase all data?' }));
  expect(await sheet.findByText('4 ledgers')).toBeTruthy();
  expect(sheet.getByText('0 expenses')).toBeTruthy();
  expect(sheet.getByText('No backup yet.')).toBeTruthy();
  expect(sheet.getByRole('button', { name: 'Back up' })).toBeTruthy();

  // Cancel keeps everything.
  fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await getDatabase().ledgers.count()).toBe(4);

  fireEvent.click(screen.getByRole('button', { name: /Erase all data/ }));
  const again = within(await screen.findByRole('dialog', { name: 'Erase all data?' }));
  await act(async () => {
    fireEvent.click(await again.findByRole('button', { name: 'Erase all data' }));
  });

  expect(await screen.findByRole('heading', { name: 'Welcome to Tally', level: 1 })).toBeTruthy();
  for (const table of getDatabase().tables) expect(await table.count()).toBe(0);
  expect(window.localStorage.getItem('tally.budgetPromptHidden.some-ledger')).toBeNull();
  expect(window.localStorage.getItem('tally.theme')).toBe('dark');
  window.localStorage.clear();
});

it("manages a category's bills from its Settings window, and links an expense back to its payment", async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Categories/ }));
  // Subscriptions is built in, so it isn't in the list to edit.
  expect(await screen.findByRole('button', { name: /^Utilities/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Subscriptions/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Utilities/ }));
  expect(await screen.findByRole('heading', { name: 'Bills' })).toBeTruthy();

  // Add one here: the editor is a New bill, starting in this category.
  fireEvent.click(screen.getByRole('button', { name: 'Add bill' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'New bill' }));
  expect(sheet.queryByRole('radiogroup', { name: 'Type' })).toBeNull();
  expect((await sheet.findByRole('button', { name: 'Utilities' })).getAttribute('aria-pressed')).toBe('true');
  expect(sheet.queryByRole('button', { name: 'Subscriptions' })).toBeNull();
  expect(sheet.queryByRole('group', { name: /Subcategory/ })).toBeNull();
  for (const key of ['8', 'Decimal point', '9', '9']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.change(sheet.getByLabelText('Name'), { target: { value: 'Broadband' } });
  fireEvent.change(sheet.getByLabelText('Note'), { target: { value: 'Fibre 500' } });
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Add Broadband · £8.99 monthly' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByRole('button', { name: /^Broadband/ })).toBeTruthy();

  const [rule] = await db.recurring.toArray();
  expect(rule).toMatchObject({ kind: 'bill', note: 'Fibre 500' });
  expect(rule).not.toHaveProperty('subcategoryId');
  const [paid] = await db.expenses.toArray();
  expect(paid).toMatchObject({ subcategoryId: null, note: 'Fibre 500' });

  // The payment it added today is listed under the bill's name and opens with a link back to it.
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  expect(await screen.findByText('Utilities · Fibre 500 · Repeats monthly')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /^Broadband/ }));
  const edit = within(await screen.findByRole('dialog', { name: 'Edit expense' }));
  expect(await edit.findByText('Added by Broadband')).toBeTruthy();
  fireEvent.click(edit.getByRole('button', { name: /Edit Broadband/ }));
  expect(await screen.findByRole('dialog', { name: 'Edit bill' })).toBeTruthy();
});

it('shows a ledger’s Subscriptions page with what’s paid, its subscriptions, and adds one there', async () => {
  const db = getDatabase();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const placement = await subscriptionsPlacement(db, everyday!.id, now);
  await addRecurring(
    db,
    { ledgerCategoryId: placement, amount: 1099, name: 'Netflix', note: 'Family plan', kind: 'subscription', every: 'month', startDate: today, endDate: null },
    today,
    now,
  );
  render(<App />);
  fireEvent.click(await within(await screen.findByRole('list', { name: 'Categories' })).findByRole('button', { name: /^Subscriptions/ }));

  expect(await screen.findByRole('heading', { name: 'Subscriptions', level: 1 })).toBeTruthy();
  expect(screen.getByText('Paid this month')).toBeTruthy();
  const yours = within(screen.getByRole('region', { name: 'Your subscriptions' }));
  expect(yours.getByRole('button', { name: /^Netflix.*Family plan.*£10\.99.*Paid/ })).toBeTruthy();
  // The breakdown is by each subscription, with no Items/Type switch.
  const breakdown = within(screen.getByRole('region', { name: 'Breakdown' }));
  expect(breakdown.queryByRole('radiogroup', { name: 'Breakdown by' })).toBeNull();
  expect(breakdown.getByRole('button', { name: /^Netflix.*£10\.99.*100%/ })).toBeTruthy();
  // Its payment is in Recent under its own name, with its note.
  expect(screen.getByText('Family plan · Repeats monthly')).toBeTruthy();

  // + Add opens a New subscription in this ledger, with no type switch and no category.
  fireEvent.click(screen.getByRole('button', { name: 'Add subscription' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'New subscription' }));
  expect(sheet.queryByRole('radiogroup', { name: 'Type' })).toBeNull();
  expect(sheet.queryByRole('group', { name: 'Category' })).toBeNull();
  expect(await sheet.findByText(/Goes in Everyday › Subscriptions/)).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('lists every ledger in Settings › Budgets and opens the chosen ledger’s budget sheet', async () => {
  render(<App />);
  await screen.findByRole('navigation', { name: 'Tabs' });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Budgets/ }));
  expect(await screen.findByRole('heading', { name: 'Budgets', level: 1 })).toBeTruthy();
  const list = within(await screen.findByRole('list', { name: 'Ledgers' }));
  expect(list.getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(':')[0])).toEqual(['Everyday', 'Giving', 'Shopping', 'Travel']);
  expect(list.getByRole('button', { name: /^Giving: No total yet\. No category budgets/ })).toBeTruthy();

  // Giving, not the home ledger, opens: a yearly budget.
  fireEvent.click(list.getByRole('button', { name: /^Giving/ }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Yearly budget' }));
  const total = sheet.getByLabelText('Total budget') as HTMLInputElement;
  fireEvent.focus(total);
  fireEvent.change(total, { target: { value: '3000' } });
  fireEvent.blur(total);
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await list.findByRole('button', { name: /^Giving: £0 of £3,000 a year, 0% spent/ })).toBeTruthy();
});
