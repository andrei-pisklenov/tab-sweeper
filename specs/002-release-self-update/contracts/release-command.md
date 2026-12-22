# Contract: Release Command

## `yarn release`

```bash
yarn release
```

Runs, in this order, and stops at the first failure:

1. `eslint .`
2. `playwright test`
3. `node scripts/release.mjs` (defaults below)

A failed lint or test run copies nothing.

## `node scripts/release.mjs [source] [target]`

| Argument | Default | Meaning |
| --- | --- | --- |
| `source` | `extension` (in the repository root) | Folder to release. Its `manifest.json` needs a three-part version. |
| `target` | `release/extension` (in the repository root) | Folder Chrome loads. Created if missing. |

Relative paths are resolved from the current directory. The tests pass temporary folders.

### Effects

- Copies every file of `source` whose bytes differ from `target` (names that start with a dot are
  skipped), and removes files from `target` that `source` no longer has.
- Writes `target/manifest.json` last, with version `<source version>.<release number>`, unless
  nothing changed. See [data-model.md](../data-model.md) for the numbering.

### Output (stdout)

New release:

```text
Tab Sweeper 1.3.0.2: 3 file(s) updated, 0 removed in release/extension.
Chrome picks it up the next time Tab Sweeper wakes up, usually within a minute of switching tabs. While its popup or settings page is open, it waits until they are closed.
```

The count of updated files includes the manifest.

Nothing changed:

```text
Tab Sweeper 1.3.0.2: nothing changed in release/extension.
```

### Errors

- Source version that is not three numbers: the script throws
  `manifest.json needs a three-part version such as 1.2.0 (the release adds the fourth), not "<version>"`
  and exits with a non-zero code before it copies anything.
