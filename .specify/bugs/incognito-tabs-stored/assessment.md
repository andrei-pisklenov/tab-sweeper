# Bug Assessment: Incognito tabs are tracked, closed into the restore list and shown to agents when Tab Sweeper is allowed in incognito

- **Slug**: incognito-tabs-stored
- **Created**: 2026-12-19
- **Source**: pasted text (found in the pre-publication code review)
- **Verdict**: valid
- **Severity**: medium

## Report (verbatim or summarized)

> `extension/manifest.json` has no `incognito` key, so Chrome uses the default `spanning`: once the
> user turns on "Allow in Incognito" for Tab Sweeper, the extension sees incognito tabs. Their URLs
> and titles then go into `chrome.storage.local` (timestamps, the restore list shown in normal
> windows) and to agents.

## Symptom

With "Allow in Incognito" on, Tab Sweeper treats incognito tabs like any other: it stores their
full addresses on disk, closes old ones into the restore list that the popup shows in normal
windows, and lists them to agents. Expected: nothing of an incognito session is written to disk
or reaches the restore list or agents (Constitution III, "Private by Design").

## Reproduction

Reproduced in Playwright's bundled Chromium (headless, fresh profile, setup done):

1. Turn on Developer mode, then grant incognito access as the "Allow in Incognito" switch does:
   `chrome.developerPrivate.updateExtensionConfiguration({ extensionId, incognitoAccess: true })`
   → `ok`; `chrome.extension.isAllowedIncognitoAccess()` → `true`.
2. Open an incognito window on `http://private.test/page?title=Private%20page`, and a background
   tab in it on `http://private-bg.test/doc?title=Private%20doc`.
3. Shift the test clock 30 days and run the automatic check (`runCheck('alarm')`).
4. Observed:
   - `chrome.storage.local` holds `t:http://private.test/page?title=Private%20page`.
   - The background incognito tab was closed; the restore list holds
     `http://private-bg.test/doc?title=Private%20doc` with the title "Private doc".
   - The agent `list` answer includes `http://private.test/page`.

## Suspected Code Paths

- `extension/manifest.json` — no `incognito` key, so the default `spanning` applies and the
  extension may be allowed into incognito windows.
- `extension/background.js` and `extension/core.js` — every `chrome.tabs.query({})`, the tab events
  and `closeTabs()` treat a tab the same whatever its `incognito` flag.

## Root Cause Hypothesis

The design never considered incognito: in `spanning` mode, one extension instance gets the events
and queries of normal and incognito windows alike, and all of its storage is the normal profile's,
on disk. Confidence: high (reproduced).

## Proposed Remediation

**Preferred**: set `"incognito": "not_allowed"` in `manifest.json`. Chrome then never lets the
extension into incognito windows, the "Allow in Incognito" switch disappears from its details, and
none of the code paths ever see an incognito tab. One line, enforced by Chrome, no new permission.

**Alternatives**:
- Skip tabs with `tab.incognito` everywhere (queries, events, closing, agents): many code paths,
  easy to miss one later, and old incognito tabs would still never close.
- `"incognito": "split"`: a second instance for incognito windows; it would still share
  `chrome.storage.local` with the normal profile, and closed incognito tabs would need a restore
  list that is not on disk. Far more design for a session that ends when its windows close.

**Files likely to change**:
- `extension/manifest.json`
- `tests/closing.spec.mjs` (a test next to the manifest checks)
- `specs/001-tab-auto-close/spec.md`, `plan.md`, `research.md` (incognito is out of scope, recorded)
- `README.md`, `SECURITY.md`, `CHANGELOG.md`

**Tests to add or update**:
- Granting incognito access as the switch does leaves `isAllowedIncognitoAccess()` false, and the
  extension cannot open an incognito window.

## Risks & Considerations

- A user who wanted Tab Sweeper in incognito windows loses that. Incognito tabs rarely live for
  days, and closing one would have meant writing it to disk.
- `not_allowed` is supported by Chromium-based browsers in general (Brave, Edge), as part of the
  extension manifest format.

## Open Questions

- None.
