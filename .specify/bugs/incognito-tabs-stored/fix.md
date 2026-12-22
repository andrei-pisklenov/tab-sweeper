# Bug Fix: Incognito tabs are tracked, closed into the restore list and shown to agents when Tab Sweeper is allowed in incognito

- **Slug**: incognito-tabs-stored
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

`extension/manifest.json` now says `"incognito": "not_allowed"`, so Chrome never lets Tab Sweeper
into incognito windows and none of its code ever sees an incognito tab. Spec 001 gets FR-048.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `extension/manifest.json` | modified | `"incognito": "not_allowed"` |
| `tests/closing.spec.mjs` | added test | Tries to allow incognito access as the switch does, then opens an incognito window with a foreground and a background tab, runs a check 30 days later, and expects no trace of them in the tabs, `chrome.storage.local` or the agent `list` answer. |
| `specs/001-tab-auto-close/spec.md` | modified | FR-048 under "Private windows". |
| `specs/001-tab-auto-close/research.md` | modified | R9: the decision, what was checked in Chromium 159.0.8154.6, rejected alternatives. |
| `specs/001-tab-auto-close/plan.md` | modified | Manifest line in the source tree. |
| `specs/001-tab-auto-close/tasks.md` | modified | T062 appended (Phase 14), done. |
| `README.md`, `SECURITY.md`, `CHANGELOG.md` | modified | Privacy bullet, security model point, `Unreleased` → Fixed. |

## Diff Highlights (optional)

```json
  "minimum_chrome_version": "121",
  "incognito": "not_allowed",
```

## Tests Added or Updated

- `tests/closing.spec.mjs` › "incognito tabs never reach Tab Sweeper, even when the user tries to
  allow it in incognito" — pins down that the switch has no effect and that incognito tabs are
  never tracked, closed or listed.

## Local Verification

- Commands run:
  - New test without the manifest line → failed: `isAllowedIncognitoAccess()` was `true`.
  - `yarn playwright test tests/closing.spec.mjs` with the fix → 18 passed.
  - `yarn lint` → clean.
- Manual checks: the reproduction from the assessment (a throwaway spec, not committed) showed the
  symptom before the fix: `t:http://private.test/page?title=Private%20page` in storage, the
  background incognito tab closed into the restore list with its title, and the agent `list`
  including it.

## Deviations from Assessment

- The assessment's test idea expected that the extension "cannot open an incognito window". In
  Chromium 159 it still can: `chrome.windows.create({ incognito: true })` opens the window but
  returns no window object, and the window's tabs stay invisible to the extension. The test checks
  that invisibility instead (the actual symptom), with both tabs opened in one `windows.create`
  call, since there is no window ID to add a tab to.
- Added T062 to `specs/001-tab-auto-close/tasks.md`, so FR-048 has its task.

## Follow-ups

- None.
