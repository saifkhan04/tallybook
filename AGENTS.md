# Agent guidelines

Rules for AI coding agents (and humans) working in this repo. See the README for the stack, setup and scripts.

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
- Describe the change itself, not the conversation, prompts or process that led to it.
- **No AI attribution:** no `Co-Authored-By` trailers and no "Generated with" lines.

## Branches and pull requests

- One branch per backlog item, named `type/short-name`, for example `feature/csv-import` or `fix/tab-bar-safe-area`.
- PR titles use the same Conventional Commits format as commit subjects.
- Merge PRs with **squash merge**: the PR title becomes the single commit subject on `main` (GitHub appends `(#N)`) and the commit body is the summary and list of changes. No merge commits.
- PR descriptions: a short summary, a list of changes and a test plan. No AI attribution footer.
- Before opening a PR, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` must pass.
- UI changes are tested on a real iPhone, installed to the Home Screen, before merging.
- Never merge, force-push or rewrite history without the repo owner's explicit go-ahead.

## Code

- Design first: no feature code until the architecture and repo structure are agreed and written down.
- Follow the iOS standalone layout rule in the README: the document must stay scrollable.
- Never commit secrets, `.env` files or service keys.

## Local-only files

Personal working files such as `BACKLOG.md` and `CLAUDE.local.md` are ignored through `.git/info/exclude` on the owner's machine. Do not add them to `.gitignore` and do not commit them.
