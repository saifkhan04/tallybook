import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createBackup } from '../data/backup.ts';
import { getDatabase } from '../data/db.ts';
import App from './App.tsx';

const tabs = () => within(screen.getByRole('navigation', { name: 'Tabs' }));

afterEach(async () => {
  cleanup();
  window.history.replaceState(null, '', '/');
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
  fireEvent.change(sheet.getByPlaceholderText('Note'), { target: { value: '  Sandwich and coffee ' } });

  expect(save.textContent).toBe('Add £6.45');
  expect((save as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(save);
  });

  expect(await screen.findByText('1 expense')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Home shows totals and tiles; the expense itself is listed in Transactions.
  expect(screen.queryByText('Sandwich and coffee')).toBeNull();
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  expect(await screen.findByText('Sandwich and coffee')).toBeTruthy();
  expect(screen.getByText('Food on the go · Quick bites')).toBeTruthy();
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

it('always repeats a subscription, with no Repeat button, and adds its first payment', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));

  for (const key of ['2', '0']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Subscriptions/ }));
  fireEvent.click(sheet.getByRole('button', { name: 'ChatGPT' }));

  expect(sheet.queryByRole('button', { name: 'Repeat' })).toBeNull();
  expect(sheet.getByRole('button', { name: 'Monthly' }).getAttribute('aria-pressed')).toBe('true');
  const save = sheet.getByRole('button', { name: /^Add £|^Add$/ });
  expect(save.textContent).toMatch(/^Add £20\.00 every month on the \d+(st|nd|rd|th)$/);

  fireEvent.click(sheet.getByRole('button', { name: 'Yearly' }));
  expect(save.textContent).toMatch(/^Add £20\.00 every year on \d+ \w+$/);
  fireEvent.click(sheet.getByRole('button', { name: 'Monthly' }));

  await act(async () => {
    fireEvent.click(save);
  });

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(tabs().getByRole('button', { name: 'Transactions' }));
  expect(await screen.findByText('Subscriptions · Repeats monthly')).toBeTruthy();
  const db = getDatabase();
  const [recurring] = await db.recurring.toArray();
  expect(recurring).toMatchObject({ amount: 2000, kind: 'subscription', every: 'month', endDate: null });
  expect((await db.expenses.toArray()).map((e) => e.recurringId)).toEqual([recurring!.id]);
});

it('lets a bill be one-off or repeating, and offers no Repeat for other categories', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  fireEvent.click(sheet.getByRole('button', { name: '9' }));
  const save = sheet.getByRole('button', { name: /^Add £|^Add$/ });

  fireEvent.click(await sheet.findByRole('button', { name: /Dining/ }));
  expect(sheet.queryByRole('button', { name: 'Repeat' })).toBeNull();
  expect(save.textContent).toBe('Add £9.00');

  // Dining's subcategories now fill the picker; the back chip shows the grid again.
  expect(sheet.getByRole('button', { name: 'Restaurants' })).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Change category (now Dining)' }));
  fireEvent.click(sheet.getByRole('button', { name: /Bills/ }));
  expect(sheet.getByRole('button', { name: 'Rent' })).toBeTruthy();
  const repeat = sheet.getByRole('button', { name: 'Repeat' });
  expect(repeat.getAttribute('aria-pressed')).toBe('false');
  expect(save.textContent).toBe('Add £9.00');

  fireEvent.click(repeat);
  expect(repeat.getAttribute('aria-pressed')).toBe('true');
  expect(save.textContent).toMatch(/^Add £9\.00 every month on the/);
  fireEvent.click(repeat);
  expect(save.textContent).toBe('Add £9.00');
});

it('switches ledger from the home title and adds to that ledger by default', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Everyday' }));
  const switcher = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  expect((await switcher.findByRole('button', { name: /^Everyday/ })).getAttribute('aria-current')).toBe('true');
  fireEvent.click(await switcher.findByRole('button', { name: /^Life/ }));

  expect(await screen.findByRole('heading', { name: 'Life', level: 1 })).toBeTruthy();
  const year = new Date().getFullYear();
  expect(within(screen.getByRole('main')).getByText(String(year))).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'No budget yet' })).getByText('Spent')).toBeTruthy();
  expect(screen.getByText('No expenses yet this year')).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('ledger')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const ledger = (await sheet.findByLabelText('Ledger')) as HTMLSelectElement;
  expect(ledger.selectedOptions[0]!.textContent).toBe('Life');

  // An annual plan in Life repeats yearly unless changed.
  fireEvent.click(await sheet.findByRole('button', { name: /Subscriptions/ }));
  expect(sheet.getByRole('button', { name: 'Yearly' }).getAttribute('aria-pressed')).toBe('true');

  // Switching ledger in quick add starts the category choice again.
  const everydayOption = [...ledger.options].find((o) => o.textContent === 'Everyday')!;
  fireEvent.change(ledger, { target: { value: everydayOption.value } });
  expect(await sheet.findByRole('button', { name: /Food on the go/ })).toBeTruthy();
  expect(sheet.queryByRole('button', { name: /Gifts/ })).toBeNull();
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
  fireEvent.change(sheet.getByLabelText('Groceries budget slider'), { target: { value: '15000' } });
  expect(sheet.getByText('£400.00')).toBeTruthy();
  expect(dining.value).toBe('£250');
  expect(save.disabled).toBe(false);

  await act(async () => {
    fireEvent.click(save);
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const summary = await screen.findByRole('region', { name: /^Budget for/ });
  expect(within(summary).getByRole('img', { name: /0% of the budget spent; £400.00 left/ })).toBeTruthy();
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
    (lc) => lc.sortOrder === 2,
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
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByText('No expenses yet this month')).toBeTruthy();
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
  fireEvent.click(await screen.findByRole('button', { name: /^Restaurants.*£15\.00$/ }));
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
  expect(await screen.findByRole('button', { name: /^Restaurants.*£15\.00$/ })).toBeTruthy();
});

it('opens a category from its tile, changes month there, and goes back to the same month at home', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const lcs = await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray();
  const dining = lcs.find((lc) => lc.sortOrder === 2)!;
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
  expect(screen.getByText('Brunch')).toBeTruthy();
  expect(window.location.pathname).toBe(`/category/${dining.id}`);

  // Forward to this month: the split and the list follow.
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByText('Spent this month')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: /^Spent in/ })).getByText('£34.50')).toBeTruthy();
  expect(screen.getByText('Flat white')).toBeTruthy();
  const split = screen.getByRole('heading', { name: 'By subcategory' }).nextElementSibling as HTMLElement;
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
  // Add a monthly bill through quick add.
  fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  let sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  for (const key of ['5', '0']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Bills/ }));
  fireEvent.click(await sheet.findByRole('button', { name: 'Internet' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Repeat' }));
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: /^Add £50\.00 every month/ }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  // Settings › Recurring payments.
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments.*1 bill, 0 subscriptions/ }));
  expect(await screen.findByRole('heading', { name: 'Recurring payments', level: 1 })).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'What goes out' })).getByText('£50.00')).toBeTruthy();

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
  const editor = within(await screen.findByRole('dialog', { name: 'Edit payment' }));
  fireEvent.click(editor.getByRole('button', { name: 'Delete' }));
  fireEvent.click(editor.getByRole('button', { name: '5' }));
  const saveButton = editor.getByRole('button', { name: /^Save £55\.00 every month/ }) as HTMLButtonElement;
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
  expect(screen.getByText('Transport · Travel')).toBeTruthy();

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
  const dining = lcs.find((lc) => lc.sortOrder === 2)!;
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
  const dining = lcs.find((lc) => lc.sortOrder === 2)!;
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
    'Date,Ledger,Category,Subcategory,Amount,Note,Repeats',
    '2026-03-14,Everyday,Dining,,12.50,"Pizza, with friends",',
    '',
  ]);
  click.mockRestore();
});

it('adds a recurring payment from Recurring payments, offering only bills and subscriptions', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add recurring payment' }));

  const sheet = within(await screen.findByRole('dialog', { name: 'Add payment' }));
  const grid = within(await sheet.findByRole('group', { name: 'Category' }));
  await waitFor(() => expect(grid.getAllByRole('button')).toHaveLength(2));
  expect(grid.getByRole('button', { name: /Bills/ })).toBeTruthy();
  expect(grid.getByRole('button', { name: /Subscriptions/ })).toBeTruthy();

  // A bill repeats without turning on Repeat.
  for (const key of ['4', '0']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(grid.getByRole('button', { name: /Bills/ }));
  expect(sheet.queryByRole('button', { name: 'Repeat' })).toBeNull();
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: /^Add £40\.00 every month/ }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await db.recurring.count()).toBe(1);
});

it('edits the shared categories from Settings: rename, subcategories with Undo, archive, and a new one', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  const [everyday] = await db.ledgers.orderBy('sortOrder').toArray();
  const dining = (await db.ledgerCategories.where('ledgerId').equals(everyday!.id).toArray()).find((lc) => lc.sortOrder === 2)!;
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
  fireEvent.click(await screen.findByRole('button', { name: /^Life/ }));

  // Rename, saved when the field is left.
  const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
  await waitFor(() => expect(name.value).toBe('Life'));
  fireEvent.change(name, { target: { value: 'Life admin' } });
  await act(async () => {
    fireEvent.blur(name);
  });
  await waitFor(async () => expect((await db.ledgers.toArray()).some((l) => l.name === 'Life admin')).toBe(true));

  // Take Charity out, with Undo; add Dining from the shared list.
  const takeOutCharity = await screen.findByRole('button', { name: 'Take Charity out of Life admin' });
  await act(async () => {
    fireEvent.click(takeOutCharity);
  });
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Charity taken out of Life admin'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Take Charity out of Life admin' })).toBeNull());
  await act(async () => {
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
  });
  expect(await screen.findByRole('button', { name: 'Take Charity out of Life admin' })).toBeTruthy();
  const dining = (await db.categories.toArray()).find((c) => c.name === 'Dining')!;
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Add a category'), { target: { value: dining.id } });
  });
  expect(await screen.findByRole('button', { name: 'Take Dining out of Life admin' })).toBeTruthy();

  // Never used, so both Archive and Delete work; Archive goes back to the list with Undo.
  expect((screen.getByRole('button', { name: 'Delete Life admin' }) as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Archive Life admin' }));
  });
  expect(await screen.findByRole('heading', { name: 'Archived' })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Life admin archived'));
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

it('names a new bill while adding its recurring payment', async () => {
  const db = getDatabase();
  render(<App />);
  expect(await screen.findByRole('list', { name: 'Categories' })).toBeTruthy();
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /Recurring payments/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add recurring payment' }));

  const sheet = within(await screen.findByRole('dialog', { name: 'Add payment' }));
  for (const key of ['2', '5']) fireEvent.click(sheet.getByRole('button', { name: key }));
  fireEvent.click(await sheet.findByRole('button', { name: /Bills/ }));
  fireEvent.click(await sheet.findByRole('button', { name: 'New bill' }));
  const field = sheet.getByLabelText('Name of the new bill');
  fireEvent.change(field, { target: { value: 'Insurance' } });
  await act(async () => {
    fireEvent.blur(field);
  });
  // The new bill is chosen, ready for the payment.
  expect((await sheet.findByRole('button', { name: 'Insurance' })).getAttribute('aria-pressed')).toBe('true');
  await act(async () => {
    fireEvent.click(sheet.getByRole('button', { name: /^Add £25\.00 every month/ }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  const insurance = (await db.subcategories.toArray()).find((s) => s.name === 'Insurance')!;
  const [rule] = await db.recurring.toArray();
  expect(rule).toMatchObject({ amount: 2500, subcategoryId: insurance.id, kind: 'bill' });
});

it('saves switcher ticks immediately, opens hidden ledgers under More, and keeps them usable', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Everyday' }));
  const switcher = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  const edit = switcher.getByRole('button', { name: 'Edit' });
  await waitFor(() => expect((edit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(edit);
  for (const name of ['Life', 'Shopping', 'Travel']) {
    const tick = await switcher.findByRole('checkbox', { name });
    await waitFor(() => expect((tick as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tick);
    await waitFor(() => expect(tick.getAttribute('aria-checked')).toBe('false'));
  }
  expect((switcher.getByRole('checkbox', { name: 'Everyday' }) as HTMLButtonElement).disabled).toBe(true);
  expect((await getDatabase().ledgers.toArray()).filter((l) => l.hidden)).toHaveLength(3);
  fireEvent.click(switcher.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Everyday' }));
  const reopened = within(await screen.findByRole('dialog', { name: 'Ledgers' }));
  const more = await reopened.findByRole('button', { name: /^More ledgers/ });
  expect(reopened.queryByRole('button', { name: /^Life/ })).toBeNull();
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(more.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(reopened.getByRole('button', { name: /^Life/ }));
  expect(await screen.findByRole('heading', { name: 'Life', level: 1 })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Hiding changes only the switcher: quick add and the budget sheet still open.
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const add = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const ledger = (await add.findByLabelText('Ledger')) as HTMLSelectElement;
  expect(ledger.selectedOptions[0]!.textContent).toBe('Life');
  fireEvent.click(add.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Set budget' }));
  expect(await screen.findByRole('dialog', { name: /budget/i })).toBeTruthy();
});

it('shows hidden ledgers in Settings and reorders within each group', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const db = getDatabase();
  const ledgers = await db.ledgers.orderBy('sortOrder').toArray();
  const travel = ledgers.find((l) => l.name === 'Travel')!;
  const life = ledgers.find((l) => l.name === 'Life')!;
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
  const hidden = within(screen.getByRole('region', { name: 'Under More ledgers' }));
  expect(hidden.getByRole('button', { name: /^Life/ })).toBeTruthy();
  expect(hidden.getByRole('button', { name: /^Travel/ })).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Archived' })).getByRole('button', { name: /^Shopping/ })).toBeTruthy();
  fireEvent.keyDown(hidden.getByRole('button', { name: 'Move Travel' }), { key: 'ArrowUp' });
  await waitFor(async () => {
    const saved = await db.ledgers.orderBy('sortOrder').toArray();
    expect(saved.filter((l) => !l.archived && l.hidden).map((l) => l.name)).toEqual(['Travel', 'Life']);
    expect(saved.find((l) => l.name === 'Everyday')!.hidden).toBe(false);
  });
});

it('opens Move from a category row, keeps history by default, and restores the move with Undo', async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const db = getDatabase();
  const life = (await db.ledgers.toArray()).find((l) => l.name === 'Life')!;
  const gifts = (await db.categories.toArray()).find((c) => c.name === 'Gifts')!;
  const source = (await db.ledgerCategories.where('ledgerId').equals(life.id).toArray()).find((lc) => lc.categoryId === gifts.id)!;
  const sample = { id: 'sample-move-expense', ledgerCategoryId: source.id, subcategoryId: null, amount: 2400, date: '2025-02-12', note: 'Sample gift', recurringId: null, ownerId: null, updatedAt: new Date().toISOString(), deletedAt: null };
  await act(async () => { await db.expenses.add(sample); });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Ledgers/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Life/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move Gifts to another ledger' }));
  const dialog = await screen.findByRole('dialog', { name: 'Move Gifts' });
  const sheet = within(dialog);
  const leave = await sheet.findByRole('radio', { name: /^Leave them in Life/ });
  expect(leave.getAttribute('aria-checked')).toBe('true');
  expect(sheet.getByText('Its 1 past expense (£24.00)')).toBeTruthy();
  expect(sheet.getByRole('radio', { name: /^Everyday/ }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((await db.ledgerCategories.get(source.id))!.archived).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Move Gifts to another ledger' }));
  const reopened = within(await screen.findByRole('dialog', { name: 'Move Gifts' }));
  const move = await reopened.findByRole('button', { name: 'Move to Everyday' });
  await act(async () => { fireEvent.click(move); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Move Gifts to another ledger' })).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Gifts moved to Everyday');
  expect(await db.expenses.get(sample.id)).toEqual(sample);
  await act(async () => { fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' })); });
  expect(await screen.findByRole('button', { name: 'Move Gifts to another ledger' })).toBeTruthy();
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
  await act(async () => { fireEvent.keyDown(list.getByRole('button', { name: 'Move Bills' }), { key: 'ArrowRight' }); });
  await waitFor(() => expect(list.getAllByRole('listitem')[1]!.textContent).toBe(before[0]));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Add expense' }));
  const choices = await sheet.findByRole('group', { name: 'Category' });
  expect((await within(choices).findAllByRole('button')).map((button) => button.textContent).slice(0, 2)).toEqual(['Subscriptions', 'Bills']);
});

it('reverses Used in additions and removes just one ledger with history and budget Undo', async () => {
  const db = getDatabase();
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const everyday = (await db.ledgers.toArray()).find((l) => l.name === 'Everyday')!;
  const life = (await db.ledgers.toArray()).find((l) => l.name === 'Life')!;
  const dining = (await db.categories.toArray()).find((c) => c.name === 'Dining')!;
  const source = (await db.ledgerCategories.toArray()).find((lc) => lc.ledgerId === everyday.id && lc.categoryId === dining.id)!;
  const now = new Date();
  const year = now.getFullYear();
  const date = `${year}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const sync = { ownerId: null, updatedAt: now.toISOString(), deletedAt: null };
  const originalBudgets = [
    { ...sync, id: 'used-in-past', ledgerCategoryId: source.id, startsFrom: `${year - 1}-12`, amount: 10000 },
    { ...sync, id: 'used-in-current', ledgerCategoryId: source.id, startsFrom: date.slice(0, 7), amount: 20000 },
    { ...sync, id: 'used-in-future', ledgerCategoryId: source.id, startsFrom: `${year + 1}-01`, amount: 30000 },
  ];
  await act(async () => {
    await db.budgets.bulkAdd(originalBudgets);
    await db.expenses.add({ ...sync, id: 'used-in-spending', ledgerCategoryId: source.id, subcategoryId: null, amount: 1200, date, note: 'Sample meal', recurringId: null });
  });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Categories/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Dining/ }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Add to a ledger' }), { target: { value: life.id } });
  const removeLife = await screen.findByRole('button', { name: 'Remove Dining from Life' });
  const placement = (await db.ledgerCategories.toArray()).find((lc) => lc.ledgerId === life.id && lc.categoryId === dining.id && lc.deletedAt === null)!;
  await act(async () => { fireEvent.click(removeLife); });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Dining from Life' })).toBeNull());
  expect((await db.ledgerCategories.get(placement.id))!.deletedAt).not.toBeNull();
  await act(async () => { fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' })); });
  await screen.findByRole('button', { name: 'Remove Dining from Life' });
  expect((await db.ledgerCategories.get(placement.id))!.deletedAt).toBeNull();

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Dining from Everyday' })); });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Dining from Everyday' })).toBeNull());
  expect(screen.getByRole('button', { name: 'Remove Dining from Life' })).toBeTruthy();
  expect(await db.expenses.get('used-in-spending')).toMatchObject({ ledgerCategoryId: source.id, amount: 1200, deletedAt: null });
  expect(await db.ledgerCategories.get(source.id)).toMatchObject({ archived: true, deletedAt: null });
  expect(await db.budgets.get('used-in-past')).toMatchObject({ amount: 10000 });
  expect((await db.budgets.get('used-in-current'))!.amount).toBe(0);
  await act(async () => { fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' })); });
  await screen.findByRole('button', { name: 'Remove Dining from Everyday' });
  expect((await db.ledgerCategories.get(source.id))!.archived).toBe(false);
  const restored = await db.budgets.where('ledgerCategoryId').equals(source.id).toArray();
  expect(restored.filter((b) => b.deletedAt === null).map((b) => [b.id, b.startsFrom, b.amount]).sort()).toEqual(originalBudgets.map((b) => [b.id, b.startsFrom, b.amount]).sort());
});

it('blocks Used in removal only in the ledger with a running recurring payment', async () => {
  const db = getDatabase();
  render(<App />);
  await screen.findByRole('heading', { name: 'Everyday', level: 1 });
  const everyday = (await db.ledgers.toArray()).find((l) => l.name === 'Everyday')!;
  const subscriptions = (await db.categories.toArray()).find((c) => c.name === 'Subscriptions')!;
  const placement = (await db.ledgerCategories.toArray()).find((lc) => lc.ledgerId === everyday.id && lc.categoryId === subscriptions.id)!;
  const now = new Date();
  await act(async () => {
    await db.recurring.add({ id: 'used-in-recurring', ownerId: null, updatedAt: now.toISOString(), deletedAt: null, ledgerCategoryId: placement.id, subcategoryId: null, kind: 'subscription', amount: 999, note: null, every: 'month', startDate: `${now.getFullYear() + 1}-01-01`, endDate: null, paused: true });
  });
  fireEvent.click(tabs().getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Categories/ }));
  fireEvent.click((await screen.findAllByRole('button', { name: /^Subscriptions/ }))[0]!);
  const removeEveryday = await screen.findByRole('button', { name: 'Remove Subscriptions from Everyday' });
  await act(async () => { fireEvent.click(removeEveryday); });
  expect((await screen.findByRole('alert')).textContent).toContain('Everyday still has a recurring payment');
  expect(await db.ledgerCategories.get(placement.id)).toMatchObject({ archived: false, deletedAt: null });
  expect(screen.queryByRole('status')).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Subscriptions from Life' })); });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Subscriptions from Life' })).toBeNull());
  expect(screen.getByRole('button', { name: 'Remove Subscriptions from Everyday' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
