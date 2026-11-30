# Architecture

How Tally is built, and the rules that keep it maintainable as it grows. Read this before adding a feature. Changing a decision here needs a pull request that updates this file first.

## Goals

1. **Fast and offline.** Every screen reads from the phone's own database, so the app opens instantly and works with no signal. HTTPS hosting delivers the app and its updates; device sync is deferred.
2. **Keep a separate backup.** The app requests persistent local storage and can export a full backup at any time. This phase has no cloud copy: manual backups are required to recover from losing the device or its stored data.
3. **Simple to change.** Business rules live in plain TypeScript with tests, away from React and the database, so screens can be redesigned without touching the rules.
4. **Ready for later phases.** This phase is one person using their iPhone. The data model already has an owner on every row, so later accounts, device sync and shared ledgers add rules rather than a rewrite.

## Product model

These are the words used in code, the database and the UI.

| Term | Meaning |
|---|---|
| **Category** | An entry in the shared category list, such as Dining or Transport, with a name, icon and colour. |
| **Subcategory** | An optional finer split inside a category, such as Dining > Cafés. Budgets are never set per subcategory. |
| **Ledger** | A budget built from categories, such as Everyday, Giving, Shopping or Travel. Its **period** is `month` or `year`. |
| **Ledger category** | A category placed in a ledger. The same category in two ledgers is two separate ledger categories, and their totals never combine. |
| **Template** | A ready-made ledger (name, period, categories) used to create a new ledger, which can then be changed. |
| **Budget** | A ledger's **total** (the most it can spend in a month or year) and, optionally, a budget for each of its categories (the most that category can take). Each is saved with the period it starts from. They're separate: category budgets don't have to add up to the total, and can add up to more. A total can instead **add up its category budgets**, in which case it follows them period by period. |
| **Expense** | An amount spent on a date, in a ledger category, with an optional subcategory and note. There is no income and no balance. |
| **Recurring payment** | A named bill or subscription (Rent, Netflix) that adds the same expense to its category every month, 3 months, 6 months or year. |

### Rules

- **Periods are calendar periods.** Months start on the 1st and years on 1 January. Nothing carries over from one period to the next.
- **Budgets never rewrite history.** Each budget row has a `startsFrom` period. A period is judged against the latest budget that started on or before it. Changing a budget applies from this period or the next one, never earlier.
- **The total and the category budgets are separate (schema v11).** Home's ring, pace and days, Reports and the ledger lists measure against the ledger's total (`ledgerTotal` in `domain/budget.ts`); tiles and category pages use each category's own budget. With no total, Home shows the No budget yet card even when categories have budgets. With `auto`, the total in each period is what the category budgets in force then add up to, so it stays right when a category is archived or moved; `amount` only records the sum when saved. The budget sheet saves both in one transaction. Settings › Budgets lists every ledger's total, how many categories have a budget and the next planned change, and opens the same sheet. Older databases and backups start with no totals.
- **Moving a category to another ledger** asks whether past expenses move too. If they do, those expenses are re-pointed to the new ledger. If not, only expenses from now on go there.
- **Bills and subscriptions belong to payments, not categories.** Each recurring payment has its own name, an optional note and a type (**Bill** or **Subscription**), with no subcategory. Expenses it adds have no subcategory and carry its note. A bill sits in a category the user picks (Utilities, say). A subscription has no category to pick: it always goes in its ledger's **Subscriptions**, a built-in category (`Category.builtIn = 'subscriptions'`, fixed name, repeat icon and violet). Subscriptions isn't in Settings › Categories or the ledger editor, can't be renamed, edited, given subcategories or picked for an expense or a bill, and nothing else can be saved in it; expenses a subscription added can't be moved out. It's placed at the end of a ledger with that ledger's first subscription, and its tile stays on Home while subscriptions run or a period has spending or a budget there. Its page shows what's been paid against the budget, what's still to come this period, the subscriptions with Paid, Due or Paused, a breakdown by subscription, the last six periods and recent payments. Payments are set up in Settings › Recurring payments (Subscription | Bill switch), on the Subscriptions page (New subscription) or a category's page and its Settings window (New bill); quick add itself only records spending that happened. The payment labels stay reserved for category, subcategory and ledger names.
- **A payment that isn't monthly can go in a monthly ledger**, but the editor and the Move category sheet warn that each payment counts in full in its month.
- **Archiving a category or taking it out of a ledger says so first** and ends its running payments. Undo restores them. Removing a subcategory affects only the expense picker; past expenses keep its name.
- **Recurring payments are added at the start of their day.** A monthly payment due on the 29th, 30th or 31st falls on the last day of shorter months.

## Tech stack

| Concern | Choice | Why |
|---|---|---|
| App | React 19, TypeScript, Vite | Already set up. Widely used, with fast builds and good tooling. |
| Install and offline | Progressive web app via `vite-plugin-pwa` | Installs from Safari to the Home Screen, with no App Store. The service worker caches the app for offline use. |
| Local database | IndexedDB through **Dexie** | Dexie adds versioned schema upgrades, indexes and live queries that update the screen when data changes. |
| Cloud and sign-in | **Supabase** (Postgres, Auth, row-level security) | Free tier, a real SQL database, and per-row access rules that already fit phases 2 and 3. |
| Hosting | **GitHub Pages** | Static hosting over HTTPS from the existing GitHub repository; GitHub Actions checks, builds and publishes `dist/` on pushes to `main`. |
| Routing | **React Router** (declarative mode) | Four tabs plus detail screens. Back-swipe and links work as on any website. |
| Styling | Plain CSS with custom properties, and CSS Modules per component | No extra library. Design tokens (colours, spacing, type) live in one file, and light and dark themes swap the token values. |
| Budget import | A Node script in `scripts/`, using **fflate** to unzip the `.xlsx` | The import runs once, so it stays out of the app. The script turns Budget's export into a Tally backup file, which the app restores. |
| Tests | Vitest, Testing Library, `fake-indexeddb` | Already set up for unit and component tests. `fake-indexeddb` lets data tests run without a browser. |

Libraries are added in the pull request that first needs them, never ahead of time.

## Layers

The code in `src/` is split into five layers. Dependencies only point one way, and each folder's `README.md` lists what it may import. `npm run lint` enforces this with [`scripts/check-layers.ts`](../scripts/check-layers.ts), which also stops features importing each other and keeps `domain` free of packages.

```mermaid
flowchart LR
  app --> features
  features --> data
  data --> domain
  app --> ui
  features --> ui
  ui -. types only .-> domain
```

| Layer | Holds | Must not |
|---|---|---|
| `domain` | Types, money and date helpers, budget maths, recurring schedules, validation, the backup format | Use React, the browser, the network or the database |
| `data` | The Dexie database and its migrations, repositories, the sync engine, the Supabase client, backup and restore, CSV export | Contain React components |
| `ui` | Design tokens, themes and shared components: buttons, sheets, tiles, chips, the amount keypad, charts | Read or write data, or hold feature logic |
| `features` | One folder per feature with its screens, components and hooks | Import from another feature |
| `app` | The root component, routes, the tab bar, providers and start-up work (database open, recurring catch-up, sync) | Hold business rules |

Planned feature folders: `home`, `quick-add`, `category-detail`, `transactions`, `reports`, `budgets`, `ledgers`, `categories`, `recurring`, `settings`, `backup`.

Quick add is opened from several screens. The `app` layer owns the sheet's open state and renders it, so features don't import each other.

## Data model

All amounts are whole pence. All rows have the sync fields listed under [Sync](#sync).

```
Category        id, name, icon, colour, sortOrder, archived, builtIn?
Subcategory     id, categoryId, name, sortOrder, archived
Ledger          id, name, icon, period ('month' | 'year'), currency ('GBP'),
                sortOrder, archived, hidden
LedgerCategory  id, ledgerId, categoryId, sortOrder
Budget          id, ledgerCategoryId, startsFrom ('2026-12' or '2026'), amount
LedgerBudget    id, ledgerId, startsFrom, amount, auto
Expense         id, ledgerCategoryId, subcategoryId?, amount, date, note?,
                recurringId?
Recurring       id, name, note?, kind ('bill' | 'subscription'), ledgerCategoryId,
                amount, every ('month' | '3-months' | '6-months' | 'year'),
                startDate, endDate?, paused
```

- **Expenses point at a ledger category**, not at a ledger and a category separately. That is what keeps "Food" in Travel apart from "Food" in Everyday. A move reuses or creates a destination placement and archives the source, so history can stay in its original ledger.
- **Moving a category is atomic.** Tapping it in the ledger editor opens a destination picker with Leave past expenses selected by default. Future-dated expenses and recurring rules follow the category; past expenses move only when requested. Recurring IDs and schedules stay unchanged, and due payments are caught up in the source before the move. Existing destination categories are reused. Earlier budgets stay in the source, its budget stops from the current period, and destination budgets stay unchanged. Undo restores the moved records and exact source budget rows, including planned changes. No schema change is needed.
- **Hidden ledgers stay active.** `Ledger.hidden` only puts them under More ledgers in the switcher; spending, budgets, Reports and Transactions work as usual. At least one active ledger stays shown. Archiving or deleting the last shown ledger promotes the first hidden active ledger in display order, in the same transaction.
- **Totals are calculated, not stored.** Spent, left, per-day and report figures are worked out from expenses by `domain` functions. A year is about a thousand expenses, so this is fast, and stored totals can never drift out of date.
- **Templates are code, not data.** They live in `domain` and are copied into real ledgers when used.
- **Imported rows have stable IDs.** The Budget import script makes each row's ID a UUID v5 of Budget's own ID, so importing the same export twice creates no duplicates and no `source` field is needed.

## Money

- **Stored as integers in pence** (`£12.50` is `1250`). Floats are never used for money, so sums are exact.
- **Typed input is parsed as a string** (`"12.5"` → `1250`) without passing through a float.
- **Formatted with `Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })`** in one shared helper.
- **One currency (GBP) in phase 1.** Each ledger stores its currency, so another currency can be added later without changing every expense.

## Dates

- **Expense dates are calendar dates** stored as `'YYYY-MM-DD'` strings, with no time and no time zone. A coffee on 3 March stays on 3 March wherever the phone is.
- **Periods are strings too:** `'YYYY-MM'` for months and `'YYYY'` for years. Plain strings sort and compare correctly.
- **"Today"** is read from the phone's local clock once, in `app`, and passed into `domain` functions. That keeps domain code pure and lets tests pick any date.
- **Sync timestamps** (`updatedAt`, `deletedAt`) are full UTC instants, because they order changes rather than describe spending.

## IDs

- **Every row gets a random UUID on the device that creates it** (`crypto.randomUUID()`), so rows can be created offline and never clash when synced.
- **Recurring expenses get a predictable ID** made from the recurring payment's ID and the date (a UUID v5). If two devices both add the 1 December rent while offline, they create the same row, and sync merges them into one instead of charging rent twice.

## Local storage

- **The local database is the source of truth for the screen.** Screens subscribe to Dexie live queries through repository hooks, and update by themselves when data changes from a save, an import or a sync.
- **Writes go through repositories** in `data`, which validate with `domain`, set the sync fields and save in one transaction.
- **Persistent storage is requested** with `navigator.storage.persist()` at start-up, so the browser doesn't clear the database when space runs low.
- **Schema changes are numbered Dexie versions** with an upgrade function each. Upgrades are tested against a database created by the previous version.
- **Small per-device settings** (theme, last ledger opened) live in `localStorage`. They don't sync.

## Quick entry and category breakdown

Expense quick add and the payment editor share a sheet with Cancel and Add/Save in its header, sized to its content. Both start with one form card of labelled rows: Amount and Ledger for an expense; Name, Amount and Ledger for a payment. Below it come the category grid (an expense then picks an optional subcategory; a bill never does; a subscription has no grid), the date and note row (for a payment, the date is its first or next payment), the payment's Every and Ends row, and the number pad. When editing an expense, Delete expense is a separate red action below the number pad. The Bill/Subscription switch shows only when adding from Settings › Recurring payments.

In Transactions and a category's Recent list, an expense's title is its category, or its payment's name if a payment added it. The line under it holds the subcategory and the note, each only when there is one; a payment's expense starts with its category and ends with how often it repeats, and All ledgers adds the ledger. On Settings list pages, adding is a labelled row (New ledger, New category, Add recurring payment); the floating + at the bottom-right of Home, above the four evenly spaced tabs, always means Add expense and appears only on Home.

Selecting Name or Note opens the phone's normal text keyboard and hides Tally's numeric keypad. Done or tapping Amount dismisses the phone keyboard and restores the number pad; the amount cursor appears only while entering numbers. Document scrolling remains enabled.

Category detail's **Breakdown** has two views, remembered only while the app is open:

- **Items:** each bill/subscription and each subcategory, plus No subcategory, ordered by the expenses' actual spending in the selected period. A payment takes precedence over an expense's old subcategory.
- **Type:** Bills, Subscriptions and Other spending, with totals from those same expenses. Unpaid schedules contribute nothing.

Both views show a stacked bar and percentages; each row has a small solid colour square matching its slice. The Subscriptions page's breakdown is always by each subscription, without the switch. Tapping a row shows its expenses below. Archived or removed subcategories and old schedules are loaded for historical names, including schedules replaced by an edit. The screen loads all tables in one live query; the grouping is pure domain logic. Home and Reports retain their existing summaries.

## Recurring payments

On start-up and whenever the app comes back to the foreground, a catch-up step:

1. Works out, in `domain`, every due date from the payment's start up to today (and never after its end date) for each active recurring payment.
2. Creates the expenses whose predictable IDs aren't saved yet. An expense that was deleted still exists as a deleted row, so it isn't added again.

Because of the predictable IDs, the catch-up can run any number of times, on any device, without adding duplicates. Pausing or ending a payment stops future dates and leaves past expenses alone. Editing one changes future expenses only, unless the user also chooses to move its past expenses when changing category. Schema v9 derives legacy payment names before dropping their subcategory IDs; expense subcategory IDs are preserved. Schema v10 marks an existing category named Subscriptions as the built-in one, gives payments an empty note and clears expense notes that only repeated their payment's name. Database and backup upgrades use the same transformations.

## Sync

Deferred beyond the current iPhone-only phase. The following is the proposed future design for syncing one person's data across their own devices; it is not implemented or required for hosting.

- **Every row has** `ownerId`, `updatedAt` (set by the device), `deletedAt` (set instead of deleting, so deletions sync too) and `serverUpdatedAt` (set by the database).
- **Push.** Rows changed since the last sync are sent to Supabase in batches (upsert).
- **Pull.** Rows with `serverUpdatedAt` later than the last pull are fetched and saved locally.
- **Conflicts: the latest edit wins, per row.** When both sides changed the same row, the one with the later `updatedAt` is kept. For one person on a few devices this is simple and almost never loses anything that matters.
- **When it runs:** after sign-in, on start-up, when the app returns to the foreground, a few seconds after a change, and from a "Sync now" button. Without a connection, changes wait and go out later.
- **Access rules.** Row-level security in Postgres allows each user to read and write only rows where `ownerId` is their own user ID. Phase 3 adds ledger members and widens the rules for shared ledgers.
- **Postgres schema changes** live as numbered SQL files in `supabase/migrations` and are applied with the Supabase CLI.
- **Deleted rows** are cleaned up locally once they have synced. The server keeps them for 90 days so a device that was offline for a while still learns about them.

## Import, backup and export

- **Backup and restore** (Settings > Backup and restore). A backup is one JSON file: `format` (`tally-backup`), `schemaVersion`, `createdAt` and every row of every table, deleted rows included so deletions survive a restore. Back up now hands the file to the iPhone share sheet (Save to Files, AirDrop), or downloads it where sharing files isn't available, such as the plain-HTTP dev server. Restoring checks the format, the version and every row before anything changes, shows what the backup holds, and after confirmation replaces all local data in one transaction. A backup from a newer schema is refused; one from an older schema is upgraded first (no older backups exist yet, so the oldest restorable version is 4).
- **Import from Budget** is a one-off Node script, `scripts/`, run on a computer. It reads Budget's `.xlsx` export, maps it to Tally's ledgers and categories (with tests using made-up sample rows) and writes a Tally backup file, which is then restored on the phone. It handles the export's quirks: dates from the UTC column, amounts from the number column rounded to pence, trimmed names, and columns read by cell reference because empty cells are left out.
- **Export.** Expenses export as CSV (date, ledger, category, subcategory, amount, note, payment, repeats), which any spreadsheet or other app can read.
- **Files stay with their owner.** Backup, restore and export run on the device; the Budget import runs on the owner's own computer. Nothing is uploaded.

## Screens and state

- **Routes:** `/` (Home), `/transactions`, `/reports`, `/settings` and detail routes such as `/category/:id`, `/settings/recurring` and `/settings/backup`. A small router in `app` reads the URL path; the tab bar shows only the screens that are built. Sheets (quick add, ledger switcher, set budget) open over the current screen and close with a swipe or Cancel.
- **No global state library.** Saved data comes from live queries. Screen state (the selected month, form fields) is React state in the component that owns it. The current ledger is a URL parameter (`?ledger=`), so it survives a reload.

## Look and layout

- **Design tokens** (colours, radii, spacing, type) are CSS custom properties in `ui`. Light and dark themes are two sets of values for the same tokens, chosen by a `data-theme` attribute on `<html>`.
- **No flash of the wrong theme.** A tiny inline script in `index.html` reads the saved Appearance setting (System, Light or Dark) and sets `data-theme` before the page first draws.
- **iOS layout rule.** The document must stay scrollable; see the [iOS PWA layout rule](../README.md#ios-pwa-layout-rule). Only the tab bar (with its + button) and short messages above it, such as "Added · Undo", use `position: fixed`, with safe-area padding.
- **Accessibility.** Text sizes are in `rem` so they scale with the reader's text-size setting. Touch targets are at least 44 points. Over budget is shown with words and an icon, never by colour alone. Contrast meets WCAG AA in both themes.

## Testing

| Layer | What is tested | How |
|---|---|---|
| `domain` | Every rule: money parsing, budget in force for a period, spent and left, per-day figures, recurring due dates, backup checks | Plain unit tests. This is where most tests live. |
| `data` | Repositories, schema upgrades, the recurring catch-up, sync merge and conflict rules, backup round trips | Vitest with `fake-indexeddb` and a stubbed Supabase client |
| `features`, `ui` | Key interactions only, such as Save staying disabled until an amount and category are chosen | Testing Library |
| Whole app | Layout, install, offline use and sync between two devices | By hand on an iPhone installed to the Home Screen, for every UI change |

Tests and fixtures only use made-up data.

## Security and privacy

- **No secrets in the app.** The Supabase URL and public (anon) key are safe to ship because row-level security protects the data. The service-role key is never used in the app or committed.
- **Configuration** comes from `VITE_*` environment variables, with placeholder values in `.env.example`.
- **No analytics or tracking.** The app talks only to Supabase.

## Phases 2 and 3

- **Phase 2, other people.** Open sign-up. Nothing changes in the data model, because every row already has an owner.
- **Phase 3, shared ledgers.** A `LedgerMember` table (ledger, user, role) and wider row-level security rules let invited people read and write a shared ledger's rows. Categories used by a shared ledger become visible to its members. "Latest edit wins" is reviewed then, because more than one person may edit the same expense.
