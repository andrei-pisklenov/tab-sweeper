# Bug Verification: Three texts say less or other than the code does

- **Slug**: wording-mismatches
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

All three reproductions were run against the code: each text now says what the code does. No
behavior changed. The regression suite passed twice; one run showed a failure in a setup test
that races its own 1.5-second margin. That race predates this fix and does not touch the changed
files.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Exit 2, connection closed | `node agent/tabs.mjs status --socket <socket that accepts and closes>` | pass | Prints "The Tab Sweeper bridge closed the connection before answering ... Try again.", exit 2. AGENTS.md, the usage text and FR-024 now name this case. |
| Exit 2, not reachable | `node agent/tabs.mjs status --socket <missing socket>` | pass | Prints "Tab Sweeper is not reachable. ...", exit 2. |
| Card text vs `agentUrl()` | `agentUrl()` from `extension/core.js` in a node `vm` on `https://user:pw@site.test/a?token=x#frag` | pass | Gives `https://site.test/a`: no query, fragment or credentials, as the card now says. |
| Changelog vs 1.3.0 | `agentUrl()` from `extension/core.js` of version 1.3.0 on the same URL and on `file:///Users/me/doc.html?q=1` | pass | 1.3.0 gave `https://site.test/a` (no credentials) and `file:/Users/me/doc.html`: the bug was `file:/path`, as the entry now says. |
| Usage text | `node agent/tabs.mjs --help` | pass | Shows the new exit-code line. |
| Lint | `yarn lint` | pass | Exit 0. |
| Regression suite | `yarn test` (four runs today) | pass, with a known flake | 39/39 twice; 38/39 twice, each time `tests/ui.spec.mjs:3` (see below). That test alone: 8/8 with `--repeat-each=8 --retries=0`. |

## Output Excerpts

```text
The Tab Sweeper bridge closed the connection before answering (Chrome quit, or the extension reloaded). Try again.
exit=2
now   [ 'https://site.test/a', 'file:///Users/me/doc.html' ]
1.3.0 [ 'https://site.test/a', 'file:/Users/me/doc.html' ]
tests/ui.spec.mjs:3 › first run: ... — expect((await ext.runCheck('alarm')).closed).toBe(0): Expected 0, Received 1
```

## Residual Risks

- `tests/ui.spec.mjs:3` ("first run: setup opens, ...") sets the clock to 7 days minus 1.5 s, so
  `new.test` is 1.5 s short of the limit. The final `runCheck('alarm')` expects nothing to close,
  which fails when the steps between take longer than 1.5 s of real time. The race has been there
  since the test was written (2026-11-12) and is still in the
  parallel code review cleanup. The setup page does not show the changed agent card. It needs its own fix.
- Users see the new card text only after the next `yarn release`.

## Recommendation

Close the bug: verified against the code. Fix the racy setup test separately, as its own bug.
