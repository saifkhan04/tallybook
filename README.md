# Tally

A personal expense tracker built as an installable web app (PWA). It runs on iPhone, Android and the web from one codebase, works offline, and will sync across devices through Supabase. No App Store and no Apple Developer fee: you install it to the Home Screen from the browser.

> **Status:** early setup. The repo has a working dev environment and an app shell. Feature work begins once the data model and the CSV import format are settled.

## Roadmap

1. **Just me.** Feature parity with my current expense app, a cleaner UI, CSV import of my full history, CSV export, and sync across my own devices.
2. **Accounts.** Open sign-up so other people get their own private, synced data on iPhone, Android and web.
3. **Shared ledgers.** Invite people into a ledger so several of them can add and edit expenses together.

Every record will carry a `user_id` and a `ledger_id` from the start, so phases 2 and 3 extend the design instead of replacing it.

## Stack

| Area | Choice |
|---|---|
| App | React 19 + TypeScript, built with Vite |
| PWA | `vite-plugin-pwa` (manifest and service worker) |
| Local data | IndexedDB (offline-first), planned |
| Sync and auth | Supabase free tier (Postgres + Auth + row-level security), planned |
| Lint and tests | oxlint, Vitest + Testing Library |
| Hosting | Cloudflare Pages or GitHub Pages (free), planned |

## Getting started

You need Node.js 22.12 or newer. The project pins the current LTS in `.nvmrc`.

```bash
# one-time: install a Node version manager, then the pinned Node
brew install fnm
fnm install    # reads .nvmrc
fnm use

# install dependencies and start the dev server
npm install
npm run dev
```

The app opens at <http://localhost:5173> and reloads on every code change.

To make `fnm` switch Node versions automatically in new terminals, add this line to `~/.zshrc`:

```bash
eval "$(fnm env --use-on-cd)"
```

### Opening the code

Open the folder in VS Code (**File → Open Folder…**), or run `open -a "Visual Studio Code" .` from the repo root. VS Code will suggest the recommended extensions (oxlint and Vitest).

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on localhost |
| `npm run dev:phone` | Same, but reachable from other devices on your Wi-Fi |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | Type-check only |
| `npm run lint` | Run oxlint |
| `npm test` | Run the tests once |
| `npm run test:watch` | Run the tests on every change |

Before pushing, run `npm run lint && npm run typecheck && npm test`.

## Testing on your phone

1. Run `npm run dev:phone`. Vite prints a `Network:` address.
2. On your iPhone (same Wi-Fi), open that address in Safari.
3. Tap **Share → Add to Home Screen**, and keep **Open as Web App** on.

Plain `http` is enough to check the look and layout. Offline mode and the install prompt need HTTPS, so for those use a free `cloudflared` tunnel or a Cloudflare Pages preview deploy.

### iOS PWA layout rule

Learned the hard way with an early UI preview: when installed to the Home Screen, iOS only lets the page fill the whole screen (under the status bar and home indicator) while the **document itself is scrollable**.

- Do **not** set `overflow: hidden` on `html` or `body`, and do not use a fixed full-screen scroll container. Doing so left a permanent black strip at the bottom.
- Keep the root element slightly taller than the viewport (`min-height: calc(100lvh + 2px)`, already in `src/index.css`) so short screens stay scrollable.
- Use `position: fixed` only for the tab bar and the add button.
- Pad with `env(safe-area-inset-*)` and test every screen in installed mode on a real iPhone.

## Project layout

```
.
├── public/        Static assets and PWA icons
├── src/
│   ├── app/       App shell: root component, routing, providers, tab bar
│   ├── features/  One folder per feature (screens, components, hooks)
│   ├── data/      Local database, sync, Supabase client, CSV import/export
│   ├── domain/    Pure business logic and types (no React, no I/O)
│   ├── ui/        Shared components and design tokens
│   ├── main.tsx   Entry point
│   └── index.css  Global styles
├── index.html     Entry HTML with the iOS standalone meta tags
├── vite.config.ts Vite, PWA manifest and Vitest config
└── .nvmrc         Pinned Node version
```

Dependencies point one way: `app → features → data → domain`, with `ui` shared by `app` and `features`. Each folder has a short README with its rules. This layout is provisional and will be finalised during the architecture design.

A `supabase/` folder for the database schema and migrations will be added when sync work starts.

## Conventions

- **Branches:** `type/short-name`, lowercase and hyphenated, for example `feature/csv-import` or `fix/tab-bar-safe-area`. Work happens on branches and merges into `main`.
- **Commits and PR titles:** [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), for example `feat(import): add CSV importer`, so changelogs can be generated. Full rules are in `AGENTS.md`.
- **Secrets:** never commit `.env` files or service keys. Supabase's anon key is designed to be public, but the service-role key is not. Share a `.env.example` with placeholder values instead.
- **Names:** the repo is `tallybook`, and the app is shown as **Tally** under the Home Screen icon.

## Workflow

Design comes before code: the architecture and repo structure are agreed and written down before feature work starts. After that, every piece of work follows the same loop:

1. Pick the next item from the backlog.
2. Create a branch for it (`feature/short-name`).
3. Build it, with tests where the logic matters.
4. Test it on a real iPhone (`npm run dev:phone`, then install it to the Home Screen).
5. Run `npm run lint && npm run typecheck && npm test`, open a pull request and merge it into `main`.
