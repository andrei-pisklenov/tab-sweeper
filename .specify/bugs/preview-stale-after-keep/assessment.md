# Bug Assessment: The settings preview misses a Keep made elsewhere

- **Slug**: preview-stale-after-keep
- **Created**: 2026-12-19
- **Source**: pasted text (open item from the pre-publication code review)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> The settings page's preview does not refresh after a Keep made in the popup or by an agent when no
> hold exists; it updates on the next tab event.

## Symptom

With the settings page open, Keep on a due tab in the popup (or `node agent/tabs.mjs keep <id>`)
restarts the tab's countdown, but the page's preview still lists the tab as closing at the next
check until some tab is created, removed, activated or updated, or a check runs. Expected: the
preview drops the kept tab right away, as it does when large-batch guard tabs were held.

## Reproduction

Read from the code, not run:

1. Open the settings page while at least one tab is due and no hold waits (`held` not stored).
2. In the popup, click Keep on that tab.
3. The preview on the settings page still lists it.

## Suspected Code Paths

- `extension/options.js:517` — the page refreshes its preview on `chrome.storage.onChanged` only for
  `lastCheck` and `held` in local storage, and on tab events (`:509`, `:512`).
- `extension/worker/checks.js:60` `keepTabs()` — writes only the tabs' track keys (`t:<url>`).
- `extension/worker/checks.js:46` `syncHeld()` — runs after a Keep (popup and agent paths) but
  returns at once when nothing is held, so `held` does not change and the page gets no signal.

## Root Cause Hypothesis

Confidence: high. The preview listens for the keys a check or a hold writes, not for the track
keys a Keep writes. With a hold, `syncHeld()` rewrites `held` and so refreshes the page by
accident; without one, nothing does.

## Proposed Remediation

**Preferred**: in the `storage.onChanged` listener of `extension/options.js`, also refresh the
preview when a changed local key starts with `TRACK_PREFIX` (from `core.js`). The preview is
already debounced (`schedulePreview()`, 150 ms), so the many track writes of normal browsing cost
one refresh each burst.

**Alternatives**:

- Have the worker send a runtime message after `keepTabs()`: one more message type for the same
  effect, and it misses Keeps that change storage in other ways.

**Files likely to change**:

- `extension/options.js`
- `tests/ui.spec.mjs`

**Tests to add or update**:

- Settings page open with a due tab and no hold; `keepTabs` from the worker (as the popup and the
  agent do); the preview no longer lists the tab, without any tab event.

## Risks & Considerations

- Track keys change on every tab activation and URL change, so the preview refreshes more often
  while the page is open. Each refresh is one `computeDueTabs()`; the debounce keeps that small.

## Open Questions

- None.
