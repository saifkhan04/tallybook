import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import type { BreakdownMode } from '../domain/categoryBreakdown.ts';
import { BackupScreen } from '../features/backup/BackupScreen.tsx';
import { BUDGET_SHEET_TITLE_ID, BudgetSheet } from '../features/budgets/BudgetSheet.tsx';
import { BudgetsScreen } from '../features/budgets/BudgetsScreen.tsx';
import { CategoryDetailScreen } from '../features/category-detail/CategoryDetailScreen.tsx';
import { TransactionsScreen, type TransactionsChoice } from '../features/transactions/TransactionsScreen.tsx';
import { HomeScreen, type PickedPeriod } from '../features/home/HomeScreen.tsx';
import { LEDGER_SWITCHER_TITLE_ID, LedgerSwitcher } from '../features/ledgers/LedgerSwitcher.tsx';
import { QUICK_ADD_TITLE_ID, QuickAddSheet, type SavedEntry } from '../features/quick-add/QuickAddSheet.tsx';
import { ReportsScreen, type ReportsChoice } from '../features/reports/ReportsScreen.tsx';
import { RECURRING_SHEET_TITLE_ID, RecurringSheet } from '../features/recurring/RecurringSheet.tsx';
import { RecurringScreen } from '../features/recurring/RecurringScreen.tsx';
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx';
import { CategoriesScreen } from '../features/categories/CategoriesScreen.tsx';
import { CategoryEditScreen } from '../features/categories/CategoryEditScreen.tsx';
import { NEW_CATEGORY_TITLE_ID, NewCategorySheet } from '../features/categories/NewCategorySheet.tsx';
import { MOVE_CATEGORY_TITLE_ID, MoveCategorySheet } from '../features/ledgers/MoveCategorySheet.tsx';
import { LedgerEditScreen } from '../features/ledgers/LedgerEditScreen.tsx';
import { LedgersScreen } from '../features/ledgers/LedgersScreen.tsx';
import { NEW_LEDGER_TITLE_ID, NewLedgerSheet } from '../features/ledgers/NewLedgerSheet.tsx';
import { WelcomeScreen } from '../features/welcome/WelcomeScreen.tsx';
import { getDatabase, requestPersistentStorage } from '../data/db.ts';
import { getHomePeriod, setHomePeriod } from '../data/deviceSettings.ts';
import { hasLedgers } from '../data/erase.ts';
import { listLedgers } from '../data/ledgers.ts';
import { deleteExpense, restoreExpense } from '../data/expenses.ts';
import { restoreCategory, undoDeleteCategory } from '../data/categories.ts';
import { restoreLedger, undoDeleteLedger } from '../data/ledgerSettings.ts';
import {
  catchUpRecurring,
  deleteRecurring,
  getRecurringView,
  restoreRecurring,
  setRecurringEndDate,
} from '../data/recurring.ts';
import { nextDueDate } from '../domain/recurring.ts';
import type { IsoDate } from '../domain/dates.ts';
import type { Expense, Id, RecurringKind } from '../domain/model.ts';
import type { Recurring } from '../domain/recurring.ts';
import { formatPence } from '../domain/money.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { Toast } from '../ui/Toast.tsx';
import { homeUrl, navigate, paths, useScreen } from './router.ts';
import { TabBar } from './TabBar.tsx';
import { useLedgerParam } from './useLedgerParam.ts';
import { useSystemTheme } from './theme.ts';
import { useToday } from './useToday.ts';

/** The quick add sheet: adding, or editing an expense in a ledger. A new `key` for each opening starts it fresh. */
interface QuickAddState {
  open: boolean;
  editing: { expense: Expense; ledgerId: Id } | null;
  editingRecurring: { recurring: Recurring; nextDate: IsoDate; ledgerId: Id; pastPayments: number } | null;
  /** Adding a bill or subscription (from Recurring payments or a category's page), maybe in a category already. */
  newPayment: { ledgerCategoryId: Id | null; ledgerId: Id | null; kind?: RecurringKind } | null;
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
  const screen = useScreen();
  // Home's chosen month lives here, so it's still there after visiting a category,
  // and in session storage, so it's still there when iOS reloads the app on return.
  const [homePeriod, setHomePeriodState] = useState<PickedPeriod | null>(getHomePeriod);
  const pickHomePeriod = useCallback((picked: PickedPeriod) => {
    setHomePeriodState(picked);
    setHomePeriod(picked);
  }, []);
  // Transactions' filters, for the home ledger they started from; a different home ledger starts afresh.
  const [transactions, setTransactions] = useState<{ homeLedgerId: Id; choice: TransactionsChoice } | null>(null);
  // Reports' ledger and year, kept the same way.
  const [reports, setReports] = useState<{ homeLedgerId: Id; choice: ReportsChoice } | null>(null);
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>('items');
  const [ready, setReady] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddState>({
    open: false,
    editing: null,
    editingRecurring: null,
    newPayment: null,
    key: 0,
  });
  // The recurring payment whose details sheet is open (kept while it slides away).
  const [recurringSheet, setRecurringSheet] = useState<{ open: boolean; id: Id | null }>({ open: false, id: null });
  const [switching, setSwitching] = useState(false);
  // The ledger whose budget sheet is open, if any.
  const [budgeting, setBudgeting] = useState<Id | null>(null);
  // The New category sheet; its key starts each opening afresh. From a ledger's
  // editor it starts with that ledger chosen and stays there after adding.
  const [newCategory, setNewCategory] = useState<{ open: boolean; key: number; ledgerId: Id | null }>({
    open: false,
    key: 0,
    ledgerId: null,
  });
  const openNewCategory = (forLedgerId: Id | null) =>
    setNewCategory((current) => ({ open: true, key: current.key + 1, ledgerId: forLedgerId }));
  // The New ledger sheet; its key starts each opening afresh.
  const [newLedger, setNewLedger] = useState({ open: false, key: 0 });
  const closeNewLedger = () => setNewLedger((current) => ({ ...current, open: false }));
  const openNewLedger = () => setNewLedger((current) => ({ open: true, key: current.key + 1 }));
  const [movingCategory, setMovingCategory] = useState<{ open: boolean; key: number; id: Id | null }>({
    open: false, key: 0, id: null,
  });
  const closeMoveCategory = () => setMovingCategory((current) => ({ ...current, open: false }));
  const [undoMessage, setUndoMessage] = useState<UndoMessage | null>(null);
  const hideToast = useCallback(() => setUndoMessage(null), []);
  const openQuickAdd = (
    editing: QuickAddState['editing'],
    editingRecurring: QuickAddState['editingRecurring'] = null,
    newPayment: QuickAddState['newPayment'] = null,
  ) => setQuickAdd((current) => ({ open: true, editing, editingRecurring, newPayment, key: current.key + 1 }));
  // From a category's page: start in that category, in the home ledger if it's there, else its first ledger.
  const addPaymentIn = (categoryId: Id) => {
    void Promise.all([
      db.ledgerCategories.where('categoryId').equals(categoryId).toArray(),
      listLedgers(db),
    ]).then(([placements, active]) => {
      const usable = placements.filter((lc) => lc.deletedAt === null && !lc.archived);
      const order = active.map((l) => l.id);
      const place =
        usable.find((lc) => lc.ledgerId === ledgerId) ??
        usable
          .filter((lc) => order.includes(lc.ledgerId))
          .sort((a, b) => order.indexOf(a.ledgerId) - order.indexOf(b.ledgerId))[0];
      openQuickAdd(null, null, { ledgerCategoryId: place?.id ?? null, ledgerId: place?.ledgerId ?? null, kind: 'bill' });
    });
  };
  // From an expense a payment added, or a category's page: edit the payment from its next date,
  // or show its details if it has ended.
  const editPayment = (id: Id) => {
    void getRecurringView(db, id).then((view) => {
      const next = view ? nextDueDate(view.recurring, today) : null;
      if (view && next) {
        openQuickAdd(null, { recurring: view.recurring, nextDate: next, ledgerId: view.ledger.id, pastPayments: view.payments });
      } else {
        setQuickAdd((current) => ({ ...current, open: false }));
        setRecurringSheet({ open: true, id });
      }
    });
  };
  const closeQuickAdd = () => setQuickAdd((current) => ({ ...current, open: false }));

  const onAdded = (saved: SavedEntry) =>
    setUndoMessage({
      id: `added/${saved.id}`,
      message: saved.kind === 'recurring' ? `${saved.name} added` : `${formatPence(saved.amount)} added to ${saved.name}`,
      undo: () => (saved.kind === 'expense' ? deleteExpense : deleteRecurring)(db, saved.id, new Date()),
    });
  const deleteWithUndo = (expense: Expense) => {
    deleteExpense(db, expense.id, new Date())
      .then(() => onDeleted(expense))
      .catch((error: unknown) => console.error('Could not delete', error));
  };
  const showUndo = (message: string, undo: () => Promise<void>) =>
    setUndoMessage({ id: `${message}/${Date.now()}`, message, undo });
  const onDeleted = (expense: Expense) =>
    setUndoMessage({
      id: `deleted/${expense.id}/${Date.now()}`,
      message: `${formatPence(expense.amount)} expense deleted`,
      undo: () => restoreExpense(db, expense.id, new Date()),
    });
  const ledgers = useLiveQuery(() => (ready ? listLedgers(db) : undefined), [db, ready]);
  // With no ledgers at all (a new device, or after Erase all data), Welcome asks how to start.
  const welcome = useLiveQuery(async () => (ready ? !(await hasLedgers(db)) : undefined), [db, ready]);
  const [chosenLedgerId, setChosenLedgerId] = useLedgerParam();
  // The ledger in the URL if it still exists, otherwise the first shown one (initially Everyday).
  const ledgerId = ledgers?.find((l) => l.id === chosenLedgerId)?.id ?? ledgers?.find((l) => !l.hidden)?.id;

  useSystemTheme();

  useEffect(() => {
    void requestPersistentStorage();
    db.open()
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

  const newLedgerSheet = (
    <Sheet open={newLedger.open} onClose={closeNewLedger} labelledBy={NEW_LEDGER_TITLE_ID}>
      <NewLedgerSheet
        key={newLedger.key}
        onClose={closeNewLedger}
        onCreated={(id) => {
          closeNewLedger();
          // Its empty home, where the No budget yet card offers Set budget.
          navigate(paths.home);
          setChosenLedgerId(id);
        }}
      />
    </Sheet>
  );

  if (welcome) {
    return (
      <>
        {screen.name === 'backup' ? (
          <BackupScreen
            today={today}
            fromWelcome
            onBack={() => navigate(paths.home)}
            onRestored={() => window.location.replace(homeUrl())}
          />
        ) : (
          <WelcomeScreen onStartEmpty={openNewLedger} onRestore={() => navigate(paths.backup)} />
        )}
        {newLedgerSheet}
      </>
    );
  }

  if (!ledgerId) return null;

  return (
    <>
      {screen.name === 'home' && (
        <HomeScreen
          ledgerId={ledgerId}
          today={today}
          onSwitchLedger={() => setSwitching(true)}
          onSetBudget={() => setBudgeting(ledgerId)}
          picked={homePeriod}
          onPick={pickHomePeriod}
          onOpenCategory={(ledgerCategoryId, period) => navigate(paths.category(ledgerCategoryId, period))}
        />
      )}
      {screen.name === 'transactions' && (
        <TransactionsScreen
          today={today}
          homeLedgerId={ledgerId}
          choice={transactions?.homeLedgerId === ledgerId ? transactions.choice : null}
          onChoose={(choice) => setTransactions({ homeLedgerId: ledgerId, choice })}
          onEditExpense={(expense, expenseLedgerId) => openQuickAdd({ expense, ledgerId: expenseLedgerId })}
          onDeleteExpense={deleteWithUndo}
        />
      )}
      {screen.name === 'reports' && (
        <ReportsScreen
          today={today}
          homeLedgerId={ledgerId}
          choice={reports?.homeLedgerId === ledgerId ? reports.choice : null}
          onChoose={(choice) => setReports({ homeLedgerId: ledgerId, choice })}
          onOpenCategory={(ledgerCategoryId, period) => navigate(paths.category(ledgerCategoryId, period, 'reports'))}
        />
      )}
      {screen.name === 'category' && (
        <CategoryDetailScreen
          breakdownMode={breakdownMode}
          onBreakdownMode={setBreakdownMode}
          ledgerCategoryId={screen.ledgerCategoryId}
          period={screen.period}
          today={today}
          backLabel={screen.from === 'reports' ? 'Reports' : null}
          onBack={() => navigate(screen.from === 'reports' ? paths.reports : paths.home)}
          onChangePeriod={(period) =>
            navigate(paths.category(screen.ledgerCategoryId, period, screen.from), { replace: true })
          }
          onEditExpense={(expense, expenseLedgerId) => openQuickAdd({ expense, ledgerId: expenseLedgerId })}
          onDeleteExpense={deleteWithUndo}
          onSeeAll={(categoryLedgerId, period, categoryId) => {
            setTransactions({ homeLedgerId: ledgerId, choice: { ledgerId: categoryLedgerId, period, categoryId } });
            navigate(paths.transactions);
          }}
          onAddSubscription={(subscriptionsLedgerId) =>
            openQuickAdd(null, null, { ledgerCategoryId: null, ledgerId: subscriptionsLedgerId, kind: 'subscription' })
          }
          onOpenPayment={(id) => setRecurringSheet({ open: true, id })}
        />
      )}
      {screen.name === 'settings' && (
        <SettingsScreen
          today={today}
          onOpenBackup={() => navigate(paths.backup)}
          onOpenRecurring={() => navigate(paths.recurring)}
          onOpenCategories={() => navigate(paths.categories)}
          onOpenLedgers={() => navigate(paths.ledgers)}
          onOpenBudgets={() => navigate(paths.budgets)}
          // Start again from Welcome with nothing left over in memory.
          onErased={() => window.location.replace(homeUrl())}
        />
      )}
      {screen.name === 'ledgers' && (
        <LedgersScreen
          today={today}
          onBack={() => navigate(paths.settings)}
          onOpen={(id) => navigate(paths.ledgerEdit(id))}
          onNew={openNewLedger}
        />
      )}
      {screen.name === 'ledgerEdit' && (
        <LedgerEditScreen
          ledgerId={screen.ledgerId}
          today={today}
          onBack={() => navigate(paths.ledgers)}
          onUndoable={showUndo}
          onNewCategory={(id) => openNewCategory(id)}
          onMoveCategory={(id) => setMovingCategory((current) => ({ open: true, key: current.key + 1, id }))}
          onArchived={(id, name) => {
            navigate(paths.ledgers);
            showUndo(`${name} archived`, () => restoreLedger(db, id, new Date()));
          }}
          onDeleted={(id, name, stamp) => {
            navigate(paths.ledgers);
            showUndo(`${name} deleted`, () => undoDeleteLedger(db, id, stamp, new Date()));
          }}
        />
      )}
      {screen.name === 'categories' && (
        <CategoriesScreen
          onBack={() => navigate(paths.settings)}
          onNew={() => openNewCategory(null)}
          onOpen={(categoryId) => navigate(paths.categoryEdit(categoryId))}
        />
      )}
      {screen.name === 'categoryEdit' && (
        <CategoryEditScreen
          categoryId={screen.categoryId}
          today={today}
          onBack={() => navigate(paths.categories)}
          onUndoable={showUndo}
          onArchived={(categoryId, name, snapshot) => {
            navigate(paths.categories);
            showUndo(`${name} archived`, () => restoreCategory(db, categoryId, new Date(), snapshot));
          }}
          onAddPayment={addPaymentIn}
          onOpenPayment={(id) => setRecurringSheet({ open: true, id })}
          onDeleted={(categoryId, name, stamp) => {
            navigate(paths.categories);
            showUndo(`${name} deleted`, () => undoDeleteCategory(db, categoryId, stamp, new Date()));
          }}
        />
      )}
      {screen.name === 'budgets' && (
        <BudgetsScreen today={today} onBack={() => navigate(paths.settings)} onOpen={(id) => setBudgeting(id)} />
      )}
      {screen.name === 'recurring' && (
        <RecurringScreen
          today={today}
          onBack={() => navigate(paths.settings)}
          onAdd={() => openQuickAdd(null, null, { ledgerCategoryId: null, ledgerId: null })}
          onOpen={(id) => setRecurringSheet({ open: true, id })}
        />
      )}
      {screen.name === 'backup' && (
        <BackupScreen
          today={today}
          onBack={() => navigate(paths.settings)}
          // Start again from the restored data: reload on home, which also runs the recurring catch-up.
          onRestored={() => window.location.replace(homeUrl())}
        />
      )}
      {undoMessage && (
        <Toast
          key={undoMessage.id}
          message={undoMessage.message}
          actionLabel="Undo"
          aboveFloatingAction={screen.name === 'home'}
          onAction={() => {
            undoMessage.undo().catch((error: unknown) => console.error('Could not undo', error));
            setUndoMessage(null);
          }}
          onDone={hideToast}
        />
      )}
      <TabBar screen={screen} onAdd={() => openQuickAdd(null)} />
      <Sheet open={quickAdd.open} onClose={closeQuickAdd} labelledBy={QUICK_ADD_TITLE_ID}>
        <QuickAddSheet
          key={quickAdd.key}
          ledgerId={
            quickAdd.editing?.ledgerId ?? quickAdd.editingRecurring?.ledgerId ?? quickAdd.newPayment?.ledgerId ?? ledgerId
          }
          today={today}
          onClose={closeQuickAdd}
          onSaved={onAdded}
          onDeleted={onDeleted}
          {...(quickAdd.editing ? { editing: quickAdd.editing.expense } : {})}
          {...(quickAdd.editingRecurring ? { editingRecurring: quickAdd.editingRecurring } : {})}
          {...(quickAdd.newPayment
            ? {
                newPayment: {
                  ledgerCategoryId: quickAdd.newPayment.ledgerCategoryId,
                  ...(quickAdd.newPayment.kind ? { kind: quickAdd.newPayment.kind } : {}),
                },
              }
            : {})}
          onEditPayment={editPayment}
          onManageCategories={() => {
            closeQuickAdd();
            navigate(paths.categories);
          }}
        />
      </Sheet>
      <Sheet
        open={recurringSheet.open}
        onClose={() => setRecurringSheet((current) => ({ ...current, open: false }))}
        labelledBy={RECURRING_SHEET_TITLE_ID}
      >
        {recurringSheet.id && (
          <RecurringSheet
            recurringId={recurringSheet.id}
            today={today}
            onClose={() => setRecurringSheet((current) => ({ ...current, open: false }))}
            onEdit={(view, nextDate) => {
              setRecurringSheet((current) => ({ ...current, open: false }));
              openQuickAdd(null, {
                recurring: view.recurring,
                nextDate,
                ledgerId: view.ledger.id,
                pastPayments: view.payments,
              });
            }}
            onEnded={(view, previousEndDate) =>
              setUndoMessage({
                id: `ended/${view.recurring.id}/${Date.now()}`,
                message: `${view.name} ended`,
                undo: () => setRecurringEndDate(db, view.recurring.id, previousEndDate, new Date()),
              })
            }
            onRemoved={(view) =>
              setUndoMessage({
                id: `removed/${view.recurring.id}/${Date.now()}`,
                message: `${view.name} deleted`,
                undo: () => restoreRecurring(db, view.recurring.id, new Date()),
              })
            }
          />
        )}
      </Sheet>
      <Sheet
        open={newCategory.open}
        onClose={() => setNewCategory((current) => ({ ...current, open: false }))}
        labelledBy={NEW_CATEGORY_TITLE_ID}
      >
        <NewCategorySheet
          key={newCategory.key}
          ledgerId={newCategory.ledgerId ?? ledgerId}
          onClose={() => setNewCategory((current) => ({ ...current, open: false }))}
          onCreated={(categoryId) => {
            setNewCategory((current) => ({ ...current, open: false }));
            // From a ledger's editor, stay there: the new category is already in its list.
            if (newCategory.ledgerId === null) navigate(paths.categoryEdit(categoryId));
          }}
        />
      </Sheet>
      <Sheet open={movingCategory.open} onClose={closeMoveCategory} labelledBy={MOVE_CATEGORY_TITLE_ID}>
        {movingCategory.id && (
          <MoveCategorySheet
            key={movingCategory.key}
            ledgerCategoryId={movingCategory.id}
            today={today}
            onClose={closeMoveCategory}
            onMoved={(message, undo) => {
              closeMoveCategory();
              showUndo(message, undo);
            }}
          />
        )}
      </Sheet>
      {newLedgerSheet}
      <Sheet open={budgeting !== null} onClose={() => setBudgeting(null)} labelledBy={BUDGET_SHEET_TITLE_ID}>
        {budgeting !== null && <BudgetSheet ledgerId={budgeting} today={today} onClose={() => setBudgeting(null)} />}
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
          onNewLedger={() => {
            setSwitching(false);
            openNewLedger();
          }}
        />
      </Sheet>
    </>
  );
}
