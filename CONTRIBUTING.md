# Contributing

Thanks for helping with Tally. For setup and scripts, see [Getting started](README.md#getting-started) in the README.

## Workflow

1. Create a branch from `main` (see [Branches](#branches)).
2. Make the change, with tests where the logic matters.
3. Run the checks: `npm run lint && npm run typecheck && npm test && npm run build`. The same checks run on every pull request in GitHub Actions.
4. For UI changes, test on a real iPhone with the app installed to the Home Screen (see [Testing on a phone](README.md#testing-on-a-phone)).
5. Open a pull request. It is squash-merged into `main`.

## Branches

One branch per change, named `type/short-name` in lowercase with hyphens, for example `feature/csv-import`, `fix/tab-bar-safe-area` or `docs/contributing-guide`.

## Commit messages

Follow [Conventional Commits 1.0](https://www.conventionalcommits.org/en/v1.0.0/) so changelogs can be generated automatically.

```
type(scope): short imperative subject

Optional summary of what changed and why, 3-4 lines at most.

- Bullet list of the concrete changes
- One change per bullet
```

- **Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scope** is optional and names the area, for example `app`, `domain`, `data`, `sync`, `import`, `ui`, `deps`.
- **Subject:** imperative mood, lowercase, no trailing period, 72 characters or fewer.
- **Breaking changes:** add `!` after the type (`feat(data)!: ...`) and a `BREAKING CHANGE:` footer.
- Describe the change itself, not how you arrived at it.

## Pull requests

- The title uses the Conventional Commits format, because it becomes the commit subject on `main`.
- The description has a short summary, a list of changes and a test plan.
- PRs are **squash-merged**: each PR becomes one commit on `main`, with GitHub appending the PR number, for example `feat(import): add CSV importer (#12)`. No merge commits.

## Code guidelines

- **Layers:** `src/` is split into `app`, `features`, `data`, `domain` and `ui`. Dependencies point one way (`app → features → data → domain`, with `ui` shared), and each folder's README lists what it may import.
- **Design first:** larger changes start with an agreed design before feature code is written.
- **Tests:** cover domain rules, data and sync logic; keep UI tests light.
- **iOS layout:** follow the [iOS PWA layout rule](README.md#ios-pwa-layout-rule); never lock document scrolling.
- **Secrets:** never commit `.env` files or service keys. Share a `.env.example` with placeholder values instead.
- **No real data:** never commit real financial data such as bank or expense-app exports. Tests and fixtures use made-up sample data.
- **Personal files:** keep personal notes and working files out of the repo by ignoring them locally in `.git/info/exclude`, not in `.gitignore`.
