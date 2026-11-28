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
import { deleteExpense } from '../data/expenses.ts';
import { catchUpRecurring, deleteRecurring } from '../data/recurring.ts';
import { formatPence } from '../domain/money.ts';
import { seedIfEmpty } from '../data/seed.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Toast } from '../ui/Toast.tsx';
import { navigate, useRoute } from './router.ts';
import { TabBar } from './TabBar.tsx';
import { useLedgerParam } from './useLedgerParam.ts';
import { useSystemTheme } from './theme.ts';
import { useToday } from './useToday.ts';

export default function App() {
  const db = getDatabase();
  const today = useToday();
  const route = useRoute();
  const [ready, setReady] = useState(false);
  const [adding, setAdding] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [budgeting, setBudgeting] = useState(false);
  const [lastSaved, setLastSaved] = useState<SavedEntry | null>(null);
  const hideToast = useCallback(() => setLastSaved(null), []);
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
      {lastSaved && (
        <Toast
          key={lastSaved.id}
          message={`${formatPence(lastSaved.amount)} added to ${lastSaved.categoryName}`}
          actionLabel="Undo"
          onAction={() => {
            const undo = lastSaved.kind === 'expense' ? deleteExpense : deleteRecurring;
            undo(db, lastSaved.id, new Date()).catch((error: unknown) => console.error('Could not undo', error));
            setLastSaved(null);
          }}
          onDone={hideToast}
        />
      )}
      <TabBar route={route} onAdd={() => setAdding(true)} />
      <Sheet open={adding} onClose={() => setAdding(false)} labelledBy={QUICK_ADD_TITLE_ID}>
        <QuickAddSheet ledgerId={ledgerId} today={today} onClose={() => setAdding(false)} onSaved={setLastSaved} />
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
