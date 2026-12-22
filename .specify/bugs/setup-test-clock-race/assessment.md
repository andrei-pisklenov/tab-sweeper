# Bug Assessment: Tests that race their own 1.5-second clock margin

- **Slug**: setup-test-clock-race
- **Created**: 2026-12-19
- **Source**: pasted text (seen while verifying bug `wording-mismatches`)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> tests/ui.spec.mjs 'first run: setup opens, previews what would close, and closes only the checked
> tabs' fails now and then (2 of 4 full runs on 2026-12-19): expect((await
> ext.runCheck('alarm')).closed).toBe(0) received 1. The test sets the clock offset to 7 days minus
> 1.5 s, so new.test (opened 3 s after the old tabs) is only 1.5 s short of the 7-day limit; when the
> test's own steps between setOffset and the final runCheck take longer than 1.5 s of real time,
> new.test becomes due and the check closes it.

## Symptom

The test fails when it runs slowly: its final check closes a tab it expects to stay open. Expected:
the result does not depend on how fast the machine runs the test.

## Reproduction

1. Run `yarn test` while the machine is busy (seen twice on 2026-12-19, once during another
   project's Playwright run): `tests/ui.spec.mjs:3` fails with `Expected: 0, Received: 1`.
2. Run alone, it passes (8 of 8 with `--repeat-each=8 --retries=0`): the steps then take less than
   1.5 s of real time after `setOffset`.

## Suspected Code Paths

- `tests/ui.spec.mjs:13` — `setOffset(7 * DAY - 1500)` after `sleep(3000)`.
- `extension/core.js:177` `loadContext()` — "now" is `Date.now() + testTimeOffsetMs`, so the test
  clock keeps moving with real time.
- `tests/fixtures.mjs:181` `setOffset()` — the only clock control the tests have.
- The same pattern, with the same 1.5-second margin for a tab that must not be due:
  - `tests/closing.spec.mjs:9` ("closes a tab not opened for more than X days and keeps a recent
    one"): `recent.test`;
  - `tests/closing.spec.mjs:221` ("a tab activated recently is kept ..."): the kept tab;
  - `tests/ui.spec.mjs:70` ("popup: setting, next check, count, preview, Keep and Close now with
    Undo"): the tab kept with Keep;
  - `tests/ui.spec.mjs:230` ("popup: tabs held by the large-batch guard ..."): the tabs kept with
    Keep all.

## Root Cause Hypothesis

Confidence: high. The tests make "old" and "new" tabs from a 3-second real gap and put the 7-day
limit in its middle. Because the shifted clock still runs with real time, every second the test
spends after `setOffset` moves the newer tab, and any tab whose countdown restarted after it, toward
the limit. In the setup test the final `runCheck('alarm')` comes several seconds later, and "New
tab" or the unchecked "Old two" (its countdown restarted at the setup) passes the limit when those
steps take more than 1.5 s. The race has been there since the test was written
(2026-11-12).

## Proposed Remediation

**Preferred**: let tests stop the clock.

- `extension/core.js` `loadContext()`: a second test-only key, `testNowMs`. When it is set, "now"
  is that time and does not move. `ctx.offset` becomes `now - realNow`, so code that adds the offset
  to a real time (the popup's next-check count) keeps working unchanged.
- `tests/fixtures.mjs`: `setClock(ms)` sets `testNowMs`.
- The five tests set a stopped clock instead of an offset:
  - where an old and a newer tab are compared: the middle of their `lastAccessed` times plus 7 days,
    so they sit 1.5 s on either side of the limit, whatever the test's speed;
  - where tabs are kept after the clock is set: `Date.now() + 7 days - 1.5 s` after the 3-second
    sleep. Tabs kept later stay at least 1.5 s short of the limit, because the clock no longer moves.

**Alternatives**:

- A longer real gap (for example `sleep(10000)` and a 5-second margin): no code change, but slower
  tests, and still a race on a slow enough machine.
- Lowering the offset just before the final check: hides the race, but then the test no longer
  proves that the unchecked tab got a fresh countdown.

**Files likely to change**:

- `extension/core.js` (test-only key in `loadContext()`)
- `tests/fixtures.mjs`
- `tests/ui.spec.mjs`
- `tests/closing.spec.mjs`
- `specs/001-tab-auto-close/research.md` (R10) and `specs/001-tab-auto-close/data-model.md`

**Tests to add or update**:

- The five tests above, as described. The suite stays green with `--repeat-each` under load.

## Risks & Considerations

- `testNowMs` is read in production code, like `testTimeOffsetMs`. The UI never sets either; both are
  documented as test-only.
- Tests that use `setOffset` keep their moving clock; `setOffset(0)` in other tests still means
  "no shift".
- The code review cleanup, done in parallel, edits `extension/core.js`, `tests/fixtures.mjs`,
  `tests/ui.spec.mjs` and `tests/closing.spec.mjs`, but not `loadContext()` or `setOffset()`. Its
  test edits may meet the five changed lines at merge.

## Open Questions

- None.
