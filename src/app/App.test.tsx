import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { getDatabase } from '../data/db.ts';
import App from './App.tsx';

afterEach(async () => {
  const db = getDatabase();
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
});

it('adds an expense with quick add and shows it on home', async () => {
  render(<App />);

  expect(await screen.findByRole('heading', { name: 'Everyday', level: 1 })).toBeTruthy();
  expect(await screen.findByText('No expenses yet this month')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add expense' });
  expect(document.activeElement).toBe(dialog);
  const sheet = within(dialog);
  const save = sheet.getByRole('button', { name: /^Save/ });
  expect((save as HTMLButtonElement).disabled).toBe(true);

  for (const key of ['6', 'Decimal point', '4', '5']) fireEvent.click(sheet.getByRole('button', { name: key }));
  expect((save as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(await sheet.findByRole('button', { name: /Food on the go/ }));
  fireEvent.click(sheet.getByRole('button', { name: 'Quick bites' }));
  fireEvent.change(sheet.getByPlaceholderText('Note'), { target: { value: '  Sandwich and coffee ' } });

  expect(save.textContent).toBe('Save £6.45');
  expect((save as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(save);
  });

  expect(await screen.findByText('Sandwich and coffee')).toBeTruthy();
  expect(screen.getByText('Food on the go · Quick bites')).toBeTruthy();
  expect(screen.getByText('1 expense')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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
