# Bug Fix: Tests that race their own 1.5-second clock margin

- **Slug**: setup-test-clock-race
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Tests can now stop the extension's clock (`testNowMs`, `ext.setClock()`). The five tests that put
the 7-day limit 1.5 s from a tab now use a stopped clock, so the time they take no longer decides
what is due.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `extension/core.js` | modified | `loadContext()`: test-only `testNowMs` fixes "now"; `offset` is `now - realNow`, so the popup's next-check count works unchanged. |
| `tests/fixtures.mjs` | modified | `Ext.setClock(ms)`. |
| `tests/ui.spec.mjs` | modified | Setup test: clock 7 days after the middle between the last old tab and the new one. Both popup tests (Keep, Keep all): stopped clock at `Date.now() + 7 days - 1.5 s`. |
| `tests/closing.spec.mjs` | modified | "closes a tab not opened ...": clock at the middle of the two openings plus 7 days. "a tab activated recently is kept ...": stopped clock. |
| `specs/001-tab-auto-close/research.md` | modified | R10 describes the stopped clock and why. |
| `specs/001-tab-auto-close/data-model.md` | modified | The `testNowMs` key. |

## Diff Highlights (optional)

```js
// extension/core.js, loadContext()
const now = typeof all.testNowMs === 'number' ? all.testNowMs : realNow + (Number(all.testTimeOffsetMs) || 0);
return { ..., offset: now - realNow, realNow, now };

// tests/ui.spec.mjs, setup test
await ext.setClock((work.lastAccessed + fresh.lastAccessed) / 2 + 7 * DAY);
```

## Tests Added or Updated

- `tests/ui.spec.mjs` "first run: setup opens, previews what would close, and closes only the
  checked tabs": "New tab" stays 1.5 s short of the limit and "Old two" stays short after its fresh
  countdown, for the whole test.
- `tests/ui.spec.mjs` "popup: setting, next check, count, preview, Keep and Close now with Undo" and
  "popup: tabs held by the large-batch guard wait for Close now or Keep all": kept tabs stay short of
  the limit.
- `tests/closing.spec.mjs` "closes a tab not opened for more than X days and keeps a recent one" and
  "a tab activated recently is kept even if Chrome says otherwise later": same.

## Local Verification

- `yarn lint` → clean.
- `yarn test` → 39 passed.
- The five tests, `--repeat-each=5 --workers=8 --retries=0` (more parallel browsers than the
  default, so each test runs slower) → 25 passed.

## Deviations from Assessment

- None.

## Follow-ups

- The code review cleanup, done in parallel, edits the same test files; at merge its versions of these five tests
  need the `setClock` lines too if it changed them.
