import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import { BackupScreen } from '../features/backup/BackupScreen.tsx';
import { BUDGET_SHEET_TITLE_ID, BudgetSheet } from '../features/budgets/BudgetSheet.tsx';
import { HomeScreen } from '../features/home/HomeScreen.tsx';
import { LEDGER_SWITCHER_TITLE_ID, LedgerSwitcher } from '../features/ledgers/LedgerSwitcher.tsx';
import { QUICK_ADD_TITLE_ID, QuickAddSheet, type SavedEntry } from '../features/quick-add/QuickAddSheet.tsx';
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx';
import { getDatabase, requestPersistentStorage } from '../data/db.ts';
import { listLedgers } from '../data/ledgers.ts';
import { deleteExpense, restoreExpense } from '../data/expenses.ts';
import { catchUpRecurring, deleteRecurring } from '../data/recurring.ts';
import type { Expense, Id } from '../domain/model.ts';
import { formatPence } from '../domain/money.ts';
import { seedIfEmpty } from '../data/seed.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Toast } from '../ui/Toast.tsx';
import { navigate, useRoute } from './router.ts';
import { TabBar } from './TabBar.tsx';
import { useLedgerParam } from './useLedgerParam.ts';
import { useSystemTheme } from './theme.ts';
import { useToday } from './useToday.ts';

/** The quick add sheet: adding, or editing an expense in a ledger. A new `key` for each opening starts it fresh. */
interface QuickAddState {
  open: boolean;
  editing: { expense: Expense; ledgerId: Id } | null;
  key: number;
}

/** The message above the tab bar after adding or deleting, with Undo. */
interface UndoMessage {
  id: string;
  message: string;
  undo: () => Promise<void>;
}

export default function App() {
  const db = getDatabase();
  const today = useToday();
  const route = useRoute();
  const [ready, setReady] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddState>({ open: false, editing: null, key: 0 });
  const [switching, setSwitching] = useState(false);
  const [budgeting, setBudgeting] = useState(false);
  const [undoMessage, setUndoMessage] = useState<UndoMessage | null>(null);
  const hideToast = useCallback(() => setUndoMessage(null), []);
  const openQuickAdd = (editing: QuickAddState['editing']) =>
    setQuickAdd((current) => ({ open: true, editing, key: current.key + 1 }));
  const closeQuickAdd = () => setQuickAdd((current) => ({ ...current, open: false }));

  const onAdded = (saved: SavedEntry) =>
    setUndoMessage({
      id: `added/${saved.id}`,
      message: `${formatPence(saved.amount)} added to ${saved.categoryName}`,
      undo: () => (saved.kind === 'expense' ? deleteExpense : deleteRecurring)(db, saved.id, new Date()),
    });
  const onDeleted = (expense: Expense) =>
    setUndoMessage({
      id: `deleted/${expense.id}/${Date.now()}`,
      message: `${formatPence(expense.amount)} expense deleted`,
      undo: () => restoreExpense(db, expense.id, new Date()),
    });
  const ledgers = useLiveQuery(() => (ready ? listLedgers(db) : undefined), [db, ready]);
  const [chosenLedgerId, setChosenLedgerId] = useLedgerParam();
  // The ledger in the URL if it still exists, otherwise the first one (Everyday).
  const ledgerId = ledgers?.find((l) => l.id === chosenLedgerId)?.id ?? ledgers?.[0]?.id;

  useSystemTheme();

  useEffect(() => {
    void requestPersistentStorage();
    seedIfEmpty(db, new Date())
      .then(() => setReady(true))
      .catch((error: unknown) => console.error('Could not open the database', error));
  }, [db]);

  // Adds recurring payments as their day comes: on start, and when the date
  // changes while the app is open or comes back to the foreground.
  useEffect(() => {
    if (!ready) return;
    catchUpRecurring(db, today, new Date()).catch((error: unknown) =>
      console.error('Could not add recurring payments', error),
    );
  }, [db, ready, today]);

  if (!ledgerId) return null;

  return (
    <>
      {route === '/' && (
        <HomeScreen
          ledgerId={ledgerId}
          today={today}
          onSwitchLedger={() => setSwitching(true)}
          onSetBudget={() => setBudgeting(true)}
          onEditExpense={(expense, expenseLedgerId) => openQuickAdd({ expense, ledgerId: expenseLedgerId })}
          onDeleteExpense={(expense) => {
            deleteExpense(db, expense.id, new Date())
              .then(() => onDeleted(expense))
              .catch((error: unknown) => console.error('Could not delete', error));
          }}
        />
      )}
      {route === '/settings' && <SettingsScreen today={today} onOpenBackup={() => navigate('/settings/backup')} />}
      {route === '/settings/backup' && (
        <BackupScreen
          today={today}
          onBack={() => navigate('/settings')}
          // Start again from the restored data: reload on home, which also runs the recurring catch-up.
          onRestored={() => window.location.replace('/')}
        />
      )}
      {undoMessage && (
        <Toast
          key={undoMessage.id}
          message={undoMessage.message}
          actionLabel="Undo"
          onAction={() => {
            undoMessage.undo().catch((error: unknown) => console.error('Could not undo', error));
            setUndoMessage(null);
          }}
          onDone={hideToast}
        />
      )}
      <TabBar route={route} onAdd={() => openQuickAdd(null)} />
      <Sheet open={quickAdd.open} onClose={closeQuickAdd} labelledBy={QUICK_ADD_TITLE_ID}>
        <QuickAddSheet
          key={quickAdd.key}
          ledgerId={quickAdd.editing?.ledgerId ?? ledgerId}
          today={today}
          onClose={closeQuickAdd}
          onSaved={onAdded}
          onDeleted={onDeleted}
          {...(quickAdd.editing ? { editing: quickAdd.editing.expense } : {})}
        />
      </Sheet>
      <Sheet open={budgeting} onClose={() => setBudgeting(false)} labelledBy={BUDGET_SHEET_TITLE_ID}>
        <BudgetSheet ledgerId={ledgerId} today={today} onClose={() => setBudgeting(false)} />
      </Sheet>
      <Sheet open={switching} onClose={() => setSwitching(false)} labelledBy={LEDGER_SWITCHER_TITLE_ID}>
        <LedgerSwitcher
          currentLedgerId={ledgerId}
          today={today}
          onChoose={(id) => {
            setChosenLedgerId(id);
            setSwitching(false);
            window.scrollTo({ top: 0 });
          }}
          onClose={() => setSwitching(false)}
        />
      </Sheet>
    </>
  );
}
