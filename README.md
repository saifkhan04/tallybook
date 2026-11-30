# Tally

Tally is an expense tracker for logging day-to-day spending and seeing where your money goes.

It is a Progressive Web App (PWA): you install it to the Home Screen straight from the browser on iPhone, Android or desktop, with no app store involved. This phase is for use on one iPhone: data stays on the device, the app works offline, and manual backups keep a separate copy. Accounts and device sync are deferred.

> **Status:** early development. The app shell and tooling are in place; features are being built.

## Stack

| Area | Choice |
|---|---|
| App | React 19 + TypeScript, built with Vite |
| PWA | `vite-plugin-pwa` (manifest and service worker) |
| Local data | IndexedDB (offline-first), planned |
| Sync and auth | Deferred; no account required for this phase |
| Lint and tests | oxlint, Vitest + Testing Library |
| Hosting | GitHub Pages over HTTPS, deployed with GitHub Actions |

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

VS Code users will be offered the recommended extensions (oxlint and Vitest) when opening the folder.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on localhost |
| `npm run dev:phone` | Same, but reachable from other devices on the local network |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | Type-check only |
| `npm run lint` | Run oxlint and the layer import check |
| `npm run lint:layers` | Run only the layer import check |
| `npm test` | Run the tests once |
| `npm run test:watch` | Run the tests on every change |
| `npm run budget-to-tally -- [export.xlsx] [backup.json] [--budgets budgets.md] [--names names.md]` | One-off: turn the Budget app's `.xlsx` export into a Tally backup file to restore on the phone (defaults: `~/Desktop/Budget.xlsx` in, `~/Desktop/tally-backup-from-budget.json` out; the output must be outside the repo). Starting budgets only come from `--budgets`, a Markdown file of tables; a table's **Total** row sets that ledger's own total (category budgets are then limits that can add up to more), and a ledger without one gets a total that adds up its category budgets. `--names` (default `notes/payment-names.md` if it exists) renames payments from a `\| Payment \| Amount \| Name \|` table, for example to tell two bills called Phone apart |

## Testing on a phone

1. Run `npm run dev:phone`. Vite prints a `Network:` address.
2. On a phone on the same Wi-Fi, open that address in the browser (Safari on iPhone).
3. Tap **Share → Add to Home Screen**, and keep **Open as Web App** on.

Plain `http` is enough to check the look and layout. Offline mode and the install prompt need HTTPS, so for those use a tunnel such as `cloudflared` or a preview deploy.

### GitHub Pages

The production address is <https://saifkhan04.github.io/tallybook/>. In the repository's **Settings → Pages**, choose **GitHub Actions** as the publishing source. The Deploy to GitHub Pages workflow checks and builds the app on pushes to `main`, then publishes only `dist/`. Pull requests check both the local and Pages builds.

The Pages build uses `npm run build -- --mode github-pages`, which sets the asset base to `/tallybook/`. Screen links use fragments, for example `/tallybook/#/transactions`, so opening or refreshing a screen doesn't require a server rewrite. The manifest, icons and service worker stay under `/tallybook/`. Normal development and builds keep the existing root paths.

On iPhone, open the production address in Safari, then **Share → Add to Home Screen**. A new address has separate storage: back up the current installed app first, and restore that backup inside the new Home Screen app. Keep manual backups; hosting doesn't store expenses on GitHub. Test opening the installed app on mobile data, reopening it in airplane mode, and cancelling a backup share without changing Last backup.

If a release breaks a key flow, revert its code change with a new pull request and redeploy. Keep the same production address so the phone keeps its database; don't erase the app or its data to roll back a release.

### iOS PWA layout rule

When installed to the Home Screen, iOS only lets the page fill the whole screen (under the status bar and home indicator) while the **document itself is scrollable**.

- Do **not** set `overflow: hidden` on `html` or `body`, and do not use a fixed full-screen scroll container. Either leaves a black strip at the bottom of the screen.
- Keep the root element slightly taller than the viewport (`min-height: calc(100lvh + 2px)`, already in `src/index.css`) so short screens stay scrollable.
- Use `position: fixed` only for the tab bar (with its add button) and short messages shown above it, such as "Added · Undo".
- Pad with `env(safe-area-inset-*)` and test every screen in installed mode on a real iPhone.

## Project layout

```
.
├── .github/       GitHub Actions workflow that runs the checks on every PR
├── docs/          Architecture and design decisions
├── public/        Static assets and PWA icons
├── scripts/       Repo tooling: the layer import check and the Budget import script
├── src/
│   ├── app/       App shell: root component, routing, providers, tab bar
│   ├── features/  One folder per feature (screens, components, hooks)
│   ├── data/      Local database, sync, Supabase client, backup, export
│   ├── domain/    Pure business logic and types (no React, no I/O)
│   ├── ui/        Shared components and design tokens
│   ├── main.tsx   Entry point
│   └── index.css  Global styles
├── index.html     Entry HTML with the iOS standalone meta tags
├── vite.config.ts Vite, PWA manifest and Vitest config
├── CONTRIBUTING.md Workflow, commit, pull request and code rules
├── AGENTS.md      Instructions for AI coding agents
└── .nvmrc         Pinned Node version
```

Dependencies point one way: `app → features → data → domain`, with `ui` shared by `app` and `features`. Each folder has a short README with its rules. The full design, including the data model, sync and testing approach, is in [docs/architecture.md](docs/architecture.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, branch naming, Conventional Commits, pull request and code guidelines. AI coding agents also follow [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
