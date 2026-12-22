# Quickstart: Validate Tab Auto-Close

## Automated

Once per checkout:

```bash
corepack enable
```

```bash
yarn install
```

```bash
yarn playwright install chromium
```

Then:

```bash
yarn lint
```

```bash
yarn test tests/closing.spec.mjs tests/ui.spec.mjs tests/restart.spec.mjs
```

`yarn test` without arguments runs every feature's tests. The tests run headless with a fresh
profile each and never touch your own Chrome (research R10).

| Test file | Covers in this feature |
| --- | --- |
| `tests/closing.spec.mjs` | Old tab closed, recent tab kept, decimal days, pinned kept, active tab kept in every window, kept sites with subdomains, domain normalization, audio and group toggles, pause, nothing before setup, 30-minute alarm, restore entries saved before closing (last 200, a whole batch of more than 200, also when a tab closes during the check), Keep, keyboard shortcut, large-batch guard, incognito tabs never seen |
| `tests/ui.spec.mjs` | First-run setup (preview, uncheck to keep, also across presets, Always keep site, Enter does not turn it on, Undo), popup (status, preview, Keep, Close now + Undo, restore list, search, Clear list + Undo, Restore all, All tabs, held tabs + Keep all, badge, pause, the next check after a check, the opening view), settings page (presets, decimals, validation, normalization, large-batch guard, shortcut, save, preview at the next check's time and with the guard, settings changed elsewhere) |
| `tests/restart.spec.mjs` | `lastAccessed` after a restart with a persistent profile and `--restore-last-session`, the extension's own timestamps, and the startup check |

The restart test prints a JSON report (Chromium version, `lastAccessed` before and after, the
extension's "last opened") and attaches it as `restart-result.json`.

## Manual

In a Chrome that runs Tab Sweeper (how to load it: specs/002-release-self-update):

1. Open the settings, set **Or exactly** to `0.01` days (the hint says "14 min 24 s") and save.
2. Open a page in a background tab (Ctrl/Cmd+click) and leave it alone for 15 minutes.
3. Open the popup: the tab is under **Due now**. Click **Close 1 tab now**, then **Undo**.
4. Close it again and open **Closed**: the entry is there; **Restore** brings it back in the
   background.
5. Pin a tab and check **All tabs**: it shows "Pinned" under **Always kept**.
6. Set the days back to your usual value.
