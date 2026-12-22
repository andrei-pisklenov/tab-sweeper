# Bug Assessment: A long kept-site list fails to save, and no error shows

- **Slug**: settings-sync-quota-silent
- **Created**: 2026-12-19
- **Source**: pasted text (open item from the pre-publication code review)
- **Verdict**: valid
- **Severity**: medium

## Report (verbatim or summarized)

> Settings are one `chrome.storage.sync` item, which Chrome caps at 8 KB (`QUOTA_BYTES_PER_ITEM`),
> so a kept-site list of a few hundred domains fails to save, and neither the save on the settings
> page nor the popup's Pause shows an error.

## Symptom

On the settings page, Save with a long list of sites to keep does nothing visible: no "Settings
saved" toast, no error, the page still says "Unsaved changes", and the stored settings stay as they
were, including every other field the user changed with it. Expected: the settings save, or the
page says why they cannot and what to change.

## Reproduction

Checked on 2026-12-19 with Playwright 1.65.1 and its bundled Chromium 159.0.8154.6, headless, with
the extension's own `saveSettings()` in the service worker:

1. `chrome.storage.sync.QUOTA_BYTES_PER_ITEM` is `8192`.
2. Save the default settings with 250 kept sites of 28 characters each
   (`site-number-0000.example.com`, ...): saved.
3. The same with 260 sites (8,202 bytes of key and JSON value): `saveSettings()` rejects with
   `Resource::kQuotaBytesPerItem quota exceeded`, and the stored list keeps its 250 entries.
4. The settings page path was read, not run: `save()` in `extension/options.js` has no `catch`,
   so the rejection ends the button's click handler unhandled, and nothing tells the user.

With shorter domains the limit is higher (about 450 domains of 15 characters).

## Suspected Code Paths

- `extension/core.js:84` `saveSettings()` — writes the whole settings object as the one sync item
  `settings`; no size check.
- `extension/options.js:332` `save()` and its caller, the `primary` click handler (`:492`) — no
  error path. `finishSetup()` (`:344`) does catch and shows "Could not finish the setup: ...".
- `extension/popup.js:401` `togglePause()` — no error path either. Pause makes the item one byte
  smaller (`true` instead of `false`), so the quota itself hardly ever fails it, but any other
  rejection (sync write rate limits, `MAX_WRITE_OPERATIONS_PER_MINUTE`) is silent too.
- `specs/001-tab-auto-close/spec.md` FR-042 (changes apply only when saved, the page shows
  "Unsaved changes", "Saved" ...) and FR-043 (settings follow the browser account) say nothing
  about a size limit.

## Root Cause Hypothesis

Confidence: high. FR-043 put every setting into one `chrome.storage.sync` item, and Chrome limits
one sync item to 8,192 bytes. The kept-site list is the only field that grows without bound. The
save paths assume a write never fails.

## Proposed Remediation

**Preferred**: say it before and after.

- In the settings form, count the bytes the saved item would take (`JSON.stringify` of the
  normalized settings plus the key) and treat more than `QUOTA_BYTES_PER_ITEM` as invalid input:
  Save stays off and the kept-sites field says how many characters to remove.
- `save()` and `togglePause()` catch a rejected write and show the error in a toast ("Could not
  save the settings: ..."), like `finishSetup()` does.
- Spec 001: add the limit to FR-042 or a new FR (the kept sites fit in one synced item of 8 KB; the
  page says when they do not), and the README's settings section names the limit.

**Alternatives**:

- Keep the kept sites in several sync items (`whitelist0`, `whitelist1`, ...): about 100 KB in all
  (`QUOTA_BYTES`), but every reader and the sync change handling get more complex, and a partial
  sync from another device could mix two lists.
- Keep the kept sites in `chrome.storage.local`: no practical limit, but they would no longer
  follow the browser account (FR-043).

**Files likely to change**:

- `extension/options.js`, `extension/options.html` (the message at the kept-sites field)
- `extension/popup.js`
- `extension/core.js` (a helper that measures the item, if the pages share it)
- `specs/001-tab-auto-close/spec.md`, `README.md`, `CHANGELOG.md`
- `tests/ui.spec.mjs`

**Tests to add or update**:

- Settings page: a kept-site list over the limit turns Save off and shows the message; a list just
  under it saves.
- Settings page: a write that Chrome rejects shows the error toast and keeps "Unsaved changes" (the
  test can make `chrome.storage.sync.set` reject on the page).
- Popup: Pause with a rejected write shows the error and keeps the old state.

## Risks & Considerations

- The byte count must match Chrome's: Chrome counts the key plus the JSON of the value. The test
  above saw the failure at 8,202 bytes counted that way.
- Users with a list over the limit today have never saved it, so nothing stored needs migrating.

## Open Questions

- None.
