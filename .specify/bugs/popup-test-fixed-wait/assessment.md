# Bug Assessment: A popup test waits a fixed second for a reload it cannot see

- **Slug**: popup-test-fixed-wait
- **Created**: 2026-12-19
- **Source**: pasted text (open item from the pre-publication code review)
- **Verdict**: likely valid, needs reproduction
- **Severity**: low

## Report (verbatim or summarized)

> The new popup next-check test waits a fixed second.

## Symptom

`tests/ui.spec.mjs` "popup: the next check stays current after a check that closed nothing" sleeps
1 s so that the popup's own tab finishes loading before the test runs a check. If that tab loads
later than 1 s on a slow machine, the test may fail now and then. Expected: the test waits for
something it can observe, or needs no wait.

## Reproduction

Not reproduced: the test passed every run on 2026-12-19, including 3 runs of the whole suite in a
row (`--repeat-each=3`, 144 passed) on macOS. The failure below is read from the code.

1. The popup page opens in a tab (`ext.openPage('popup.html')`); its own tab events make the popup
   reload (`scheduleReload()`, 120 ms debounce).
2. The test changes the check alarm and runs a check, which also makes the popup reload.
3. Two `load()` runs can overlap: a run that started before the alarm changed may finish after the
   newer run and render the old next-check time.

## Suspected Code Paths

- `tests/ui.spec.mjs:153` — `await sleep(1000); // the popup's own tab finishes loading ...`.
- `extension/popup.js:18` `load()` and `:38` `scheduleReload()` — nothing stops an older `load()`
  from rendering after a newer one.

## Root Cause Hypothesis

Confidence: medium. The sleep covers a race between overlapping popup loads. The same race could
show a stale popup to a user for a moment, until the next reload; it was not seen.

## Proposed Remediation

**Preferred**: give `load()` a sequence number and let only the newest run render (an older run
returns before `render()`). Then the popup never shows an older state after a newer one, and the
test can drop the sleep.

**Alternatives**:

- Keep `popup.js` as it is and make the test wait until the popup's tab reports `status:
  'complete'` (`chrome.tabs.query` in the worker) plus the 120 ms debounce: fixes the test only.

**Files likely to change**:

- `extension/popup.js`
- `tests/ui.spec.mjs`

**Tests to add or update**:

- The same test without the sleep; run it with `--repeat-each` under load to check it holds.

## Risks & Considerations

- `load()` also sets `state` fields that other handlers read; the newest run must still set all of
  them, so the guard belongs right before the state is written, not only before `render()`.

## Open Questions

- None.
