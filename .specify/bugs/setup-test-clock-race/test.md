# Bug Verification: Tests that race their own 1.5-second clock margin

- **Slug**: setup-test-clock-race
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The race reproduces on demand with the old moving clock and is gone with the stopped clock. The
five changed tests pass under stress, and the whole suite passes.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction, before the fix | Throwaway spec outside the repo, using `tests/fixtures.mjs`: old tab, 3 s, recent tab, `setOffset(7 days - 1.5 s)`, then a 3-second pause (a slow test) before `runCheck('alarm')` | pass (bug reproduced) | 2 tabs closed: the recent one too. |
| Reproduction, after the fix | Same scene with `setClock(middle of the two openings + 7 days)` | pass | 1 tab closed: the recent one stays, despite the pause. |
| Updated tests under stress | `yarn playwright test` of the five changed tests, `--repeat-each=5 --workers=8 --retries=0` | pass | 25 of 25 (run during the fix). |
| Regression suite | `yarn test` | pass | 39 of 39, twice (once during the fix, once here). |
| Lint | `yarn lint` | pass | Exit 0. |

## Output Excerpts

```text
✓ moving clock (before the fix): a slow test closes the recent tab too (7.6s)
✓ stopped clock (the fix): a slow test still keeps the recent tab (7.9s)
25 passed (26.3s)
39 passed (36.8s)
```

## Residual Risks

- The original failure needed a busy machine; the check above reproduces it with a deliberate pause
  instead. A failure from another cause on a busy machine would not be covered by this fix.
- Other tests still use the moving clock (`setOffset`). None of them compares two tabs a few seconds
  apart across the limit, which is what this race needs.

## Recommendation

Close the bug: the race was reproduced before and is gone after the fix, and the suite is green.
