import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { HomeScreen } from '../features/home/HomeScreen.tsx';
import { QUICK_ADD_TITLE_ID, QuickAddSheet } from '../features/quick-add/QuickAddSheet.tsx';
import { getDatabase, requestPersistentStorage } from '../data/db.ts';
import { listLedgers } from '../data/ledgers.ts';
import { catchUpRecurring } from '../data/recurring.ts';
import { seedIfEmpty } from '../data/seed.ts';
import { AddButton } from '../ui/AddButton.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { useSystemTheme } from './theme.ts';
import { useToday } from './useToday.ts';

export default function App() {
  const db = getDatabase();
  const today = useToday();
  const [ready, setReady] = useState(false);
  const [adding, setAdding] = useState(false);
  const ledgers = useLiveQuery(() => (ready ? listLedgers(db) : undefined), [db, ready]);
  const ledgerId = ledgers?.[0]?.id;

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
      <HomeScreen ledgerId={ledgerId} today={today} />
      <AddButton onClick={() => setAdding(true)} />
      <Sheet open={adding} onClose={() => setAdding(false)} labelledBy={QUICK_ADD_TITLE_ID}>
        <QuickAddSheet ledgerId={ledgerId} today={today} onClose={() => setAdding(false)} />
      </Sheet>
    </>
  );
}
