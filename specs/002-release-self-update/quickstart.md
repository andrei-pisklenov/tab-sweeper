# Quickstart: Validate Release Copy and Self-Update

## Prerequisites

Node.js 20.19 or later, Yarn 4 through Corepack, and Playwright's Chromium:

```bash
corepack enable
```

```bash
yarn install
```

```bash
yarn playwright install chromium
```

## Automated validation

```bash
yarn playwright test tests/release.spec.mjs
```

Expected: four tests pass.

| Test | Proves |
| --- | --- |
| the release script numbers releases and skips unchanged ones | US1, FR-003 to FR-007 |
| a copy loaded from the source folder never reloads itself, and the setup and settings say so | US4, FR-014, FR-015, FR-017 |
| a new release reloads the extension by itself, but not while one of its pages is open | US3, FR-010 to FR-013, FR-017; no warning for agents on a release copy |
| a page opened while a self-reload waits for the bridge stays open | US3, FR-011, FR-013 |

```bash
yarn playwright test tests/closing.spec.mjs -g "manifest key"
```

Expected: "the manifest key fixes the extension ID" passes (US2, FR-009).

```bash
yarn playwright test tests/agent.spec.mjs -g "through the CLI"
```

Expected: "agents list, close, keep and restore tabs through the CLI" passes. The tests load
`extension/` itself, so `status` and `list` carry the source-folder warning (US4, FR-016).

## Manual validation in your own Chrome

This changes the extension Chrome runs every day. Do it only on purpose.

1. Run `yarn release`. Expected: lint and tests pass, then
   `Tab Sweeper <version>.<n>: ... file(s) updated, ... removed in release/extension.`
2. Run `yarn release` again without changes. Expected, after lint and tests:
   `Tab Sweeper <version>.<n>: nothing changed in release/extension.`
3. In `chrome://extensions` (Developer mode on), load `release/extension` once. Open Tab Sweeper's
   settings: the page shows `Tab Sweeper <version>.<n>` and no source-folder warning.
4. Change something in `extension/`, run `yarn release`, keep the settings page open. Expected: the
   version on the page stays (the reload waits). Close the page and switch tabs; within about a
   minute, the settings page shows the next release number, and the restore list in the popup is
   unchanged.

See [contracts/release-command.md](./contracts/release-command.md) for the exact output, and
[data-model.md](./data-model.md) for the numbering rules.
