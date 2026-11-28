# features

One folder per feature (for example `expenses`, `categories`, `stats`, `import`), each holding its own screens, components and hooks.

- May import from: `data`, `domain`, `ui`.
- Features do not import from each other; shared pieces move to `ui`, `data` or `domain`.
