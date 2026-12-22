# Bug Verification: Incognito tabs are tracked, closed into the restore list and shown to agents when Tab Sweeper is allowed in incognito

- **Slug**: incognito-tabs-stored
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The reproduction from the assessment no longer reproduces: allowing incognito access has no
effect, and incognito tabs are neither tracked, closed, stored nor listed to agents. The new test
failed before the fix and passes after it; lint and the whole suite pass.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction (post-fix) | The assessment's steps in a throwaway spec (deleted afterwards): grant incognito access through `chrome.developerPrivate`, open an incognito window with a foreground and a background tab, shift the clock 30 days, run the automatic check | pass | Grant call returns `ok` but `isAllowedIncognitoAccess()` is `false`; `windows.create` returns no window; no incognito tab in `tabs.query`, no `t:` key, nothing in the restore list or the agent `list`; only the normal background tab closed |
| New test | `yarn playwright test tests/closing.spec.mjs -g incognito` | pass | Failed before the fix: `isAllowedIncognitoAccess()` was `true` |
| Regression suite | `yarn test` | pass | 41 passed |
| Lint | `yarn lint` | pass | clean |

## Output Excerpts

```text
{"granted":"ok","allowed":false,"win":null,"check":{"closed":1,...},
 "seen":{"tabs":[["about:blank",false]],"tracked":["t:about:blank"],"agentList":["about:blank"],
 "closed":[["http://normal.test/","normal.test/"]]}}
  41 passed (23.2s)
```

## Residual Risks

- Checked in Playwright's bundled Chromium 159.0.8154.6, headless. The manifest key is part of
  the extension format that Chrome, Brave and Edge share; those browsers were not run.
- Not checked: a copy that already had incognito access before this manifest change. Chrome reads
  the manifest at every load, so the self-reload for the release should apply `not_allowed`, but
  that upgrade path was not run.

## Recommendation

Close the bug — verified with the reproduction from the assessment and a regression test.
