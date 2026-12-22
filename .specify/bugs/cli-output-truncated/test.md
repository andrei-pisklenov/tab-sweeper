# Bug Verification: The agent CLI cuts its answer off at 64 KiB when its output goes to a pipe

- **Slug**: cli-output-truncated
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The reproduction from the assessment no longer reproduces: the piped answer arrives in full and
parses. The new test failed before the fix and passes after it; lint and the whole suite pass.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction (post-fix) | Stand-in bridge socket answering `closed` with 200 entries; `node agent/tabs.mjs --socket <test socket> closed --limit 200 \| wc -c`, 3 runs, then piped into `JSON.parse` | pass | 181,837 bytes each run (before: 65,536); 200 entries parsed |
| New test | `yarn playwright test tests/agent.spec.mjs -g "larger than a pipe buffer"` | pass | Failed before the fix with `Received: 65536` |
| Regression suite | `yarn test` | pass | 40 passed (39 before + the new test) |
| Lint | `yarn lint` | pass | clean |
| Exit codes | no bridge on the socket; unknown command; reader closing early (`\| head -c 100`) | pass | 2; 64; 0 on both sides, no stack trace |

## Output Excerpts

```text
  181837
  181837
  181837
entries 200
  40 passed (22.1s)
```

## Residual Risks

- Checked on macOS (Node.js 22) only. Linux pipes are synchronous in Node.js and were not
  affected; CI runs the new test on Linux and macOS.
- The reproduction used a stand-in bridge, not Chrome: the bug and the fix are in the CLI alone,
  which reads the same socket protocol either way.

## Recommendation

Close the bug — verified with the reproduction from the assessment and a regression test.
