# Implementation Plan: Tab Auto-Close

**Branch**: `001-tab-auto-close` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written after the feature shipped (versions 1.0.0 to 1.3.0 and Unreleased). It records
the design as built; the code in `extension/` is the reference.

## Summary

A Manifest V3 extension closes tabs not opened for a set number of days. A service worker runs a
check every 30 minutes (`chrome.alarms`) and at the first worker run of each browser session. "Last
opened" combines Chrome's `tab.lastAccessed` with the extension's own timestamp per URL, because
`lastAccessed` is reset by session restore for some tabs (research R1, R2). Every closed tab gets a
restore entry first. A first-run setup page, a settings page and a toolbar popup are plain HTML
pages that talk to the worker through runtime messages (contracts/runtime-messages.md).

## Technical Context

**Language/Version**: JavaScript (plain scripts, no modules, no build step) in `extension/`;
Node.js 20.19 or later (ES modules, `.mjs`) for tests and scripts.

**Primary Dependencies**: none at runtime. Chrome APIs: `tabs`, `windows`, `storage`, `alarms`,
`action`, `commands`, `runtime`. Development only: `@playwright/test` 1.65, ESLint 10
(`@eslint/js`, `globals`).

**Storage**: `chrome.storage.sync` for the settings; `chrome.storage.local` for timestamps, the
restore list, the hold and check state; `chrome.storage.session` for the session start and the
URL each tab shows (data-model.md).

**Testing**: Playwright with its bundled Chromium in headless mode, a fresh profile per test
(research R10); ESLint (`yarn lint`). CI runs both on Linux; the macOS
tests run locally and on demand.

**Target Platform**: desktop Chrome 121 or later (`minimum_chrome_version`); Chromium, Brave, Edge.

**Project Type**: browser extension: one service worker and two extension pages.

**Performance Goals**: none beyond the check interval. A check reads all tabs and all local storage
once (`chrome.storage.local.get(null)`) and writes in batches.

**Constraints**: Chrome stops an MV3 worker after about 30 seconds idle, so everything the worker
must not lose lives in storage (research R4). Memory holds only what is safe to lose, such as the
queue of storage updates; specs/002 and specs/003 add a few such values (their data-model.md). No
host permissions, no content scripts, no remote code. Tab Sweeper must never close a tab on its
own before its limit.

**Scale/Scope**: hundreds of open tabs; one timestamp per open URL; a restore list of 200 entries.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How this feature complies | Result |
| --- | --- | --- |
| I. Keep the Tab When Unsure | Uncertain "last opened" resolves to the later time (R2); a closed or left address drops its time at once (R12); restore entries are written before closing (R5); pinned and active tabs are fixed keeps, re-checked in the worker for setup; nothing closes before setup. | Pass, with the recorded exception |
| II. Plain Extension, Minimal Permissions | Plain scripts shared through `importScripts` and `<script>` tags; permissions `tabs`, `storage`, `alarms` for this feature, all in the baseline that Principle II names; no host permissions. | Pass |
| III. Private by Design | No network calls besides favicons without referrer; settings in sync storage; everything else stays on the computer, in local storage and, for the session start and the URL each tab shows, session storage; titles and URLs only through `textContent` and attributes (R9). | Pass |
| IV. Every Behavior Change Has a Headless Test | The closing rule, keeps, restore list, setup, popup, guard and restart behavior are tested in `tests/closing.spec.mjs`, `tests/ui.spec.mjs` and `tests/restart.spec.mjs`, headless; Chrome behavior findings and how they were checked are in research.md (R1, R3, R5). The requirements without an automated test are listed in Complexity Tracking. | Pass, with the recorded exceptions |
| V. The Everyday Extension Changes Only Through a Release | Not touched by this feature; see specs/002-release-self-update. | Pass (n/a) |

Re-check after Phase 1 design (data-model.md, contracts/): no new permission, no new storage area.
The only exceptions are the untested requirements in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/001-tab-auto-close/
├── plan.md              # This file
├── research.md          # Decisions, Chrome findings, test approach, limits
├── data-model.md        # Storage keys, fields and the hold lifecycle
├── quickstart.md        # How to validate the feature
├── contracts/
│   └── runtime-messages.md  # Messages from the pages to the service worker
├── checklists/
│   └── requirements.md  # Spec quality checklist
└── tasks.md             # Task list (all done)
```

### Source Code (repository root)

```text
extension/
├── manifest.json            # MV3: permissions, popup, options page, keyboard shortcut,
│                            #   kept out of incognito windows
├── background.js            # service worker entry: loads the worker scripts, registers every
│                            #   event, session start, serialized(), page messages, start-up
├── worker/                  # service worker scripts, one per concern (importScripts)
│   ├── tracking.js          # per-URL "last opened" timestamps, kept in step with tab events
│   ├── checks.js            # the check, large-batch hold, Keep, setup's last step, alarm, badge
│   └── closing.js           # restore entry first, then close; restoring
├── core.js                  # shared: settings, domains, last opened, evaluation, formatting
├── popup.html/.css/.js      # toolbar popup: status, Due now, Closed, All tabs
├── options.html/.css/.js    # first-run setup and settings (one page, two modes)
├── ui-common.js             # DOM helpers (el, favicons, toast), outline icons
├── ui.css                   # shared styles, light and dark (prefers-color-scheme)
├── icons/                   # 16/32/48/128 px PNGs, drawn by scripts/generate-icons.mjs
└── THIRD_PARTY_NOTICES.txt  # licenses of icon outlines adapted from Feather and Lucide

scripts/
└── generate-icons.mjs       # draws the icons without dependencies (yarn icons)

tests/
├── fixtures.mjs             # shared by all features: test server, Chromium launch, Ext helper
├── closing.spec.mjs         # the closing rule, keeps, restore entries, large-batch guard
├── ui.spec.mjs              # setup, popup, settings page
└── restart.spec.mjs         # restart and session restore

playwright.config.mjs        # tests/*.spec.mjs, 4 workers, output in test-results/
eslint.config.mjs            # lint rules (yarn lint); reads the shared top-level names of
                             #   core.js, ui-common.js, background.js and worker/*.js
.github/                     # CI (lint, tests on Linux; macOS on demand), Dependabot,
                             #   issue and pull request templates
```

Owned by other features: `scripts/release.mjs`, `extension/worker/release.js` and
`tests/release.spec.mjs` (specs/002-release-self-update); `agent/`, `scripts/agent-install.mjs`,
`extension/worker/bridge.js`, `agent-requests.js`, `agent-view.js` and `tests/agent.spec.mjs`
(specs/003-agent-bridge). `background.js` (the event wiring), `core.js`, `options.*` and
`manifest.json` also hold parts of those features.

**Structure Decision**: a single extension folder loaded as it is, with no build step. Shared logic
sits in `core.js` (worker and pages) and `ui-common.js` (pages). The service worker is one classic
script per concern in `worker/`, loaded by `background.js` with `importScripts` (research R13). The
worker does all tracking, closing, restoring and keeping; the pages render, save the settings, open
or switch to tabs on the user's click (and the setup page closes its own tab on **Done**), and send
the worker a message for everything else.
Tests and tooling live at the repository root.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| Principle I: an address whose tab closed with its window can hand its old time to a new background tab within 30 s of the next start: a window closed as a whole with Chrome quit before the next check, and every quit while Chrome's session restore ("Continue where you left off") is off. Also a new background tab opened in that window on an address a restored tab shows: it takes over the restored tab's time. | Chrome reports a window close and a quit the same way (`isWindowClosing`). | Forgetting on every window close resets the times of restored tabs in all windows but the last at each quit (research R12). |
| Principle IV: the requirements and edge cases below have no automated test. | Delivered before the constitution was ratified. A test comes with the next change to that behavior. | Writing all the tests now is a separate piece of work; this folder records the feature as delivered. |

Requirements and edge cases without an automated test:

- FR-002: the setup and settings pages refuse more than 3650 days, and the worker does not apply
  that cap.
- FR-004: switching to a tab restarts its countdown (a test cannot tell it from opening the tab).
- FR-006: the browser's later last-viewed time winning over Tab Sweeper's own (the reverse is
  tested).
- FR-007 and the edge case "Same address in several tabs": tabs with one address share one time.
- FR-012: duplicate kept sites dropped.
- FR-013: the reason "Playing audio" in the views (the other reasons are tested).
- FR-014: Close now and the startup check closing nothing before the setup (the periodic check is
  tested).
- FR-016: the button that checks or unchecks all tabs in the setup preview.
- FR-019: **Always keep site** only for web pages.
- FR-020: the causes `manual` (Close now) and `setup` on restore entries.
- FR-022: a tab that Chrome cannot close loses its restore entry again.
- FR-023: the restored tab opens in the last focused window and gets a fresh countdown (Restore,
  and that the tab opens in the background through the agents' restore, are tested).
- FR-024: the day groups "Yesterday" and the date ("Today" is tested).
- FR-025: search matching by address alone, and ignoring case in titles.
- FR-028: the popup stays current as tabs and settings change while it is open (the next-check line
  after a check is tested), and its "will ask first" line.
- FR-029: Due now sorted oldest first, and a click on a tab switches to it.
- FR-030: Close now with more due tabs than the large-batch limit.
- FR-031: **Closes later** in All tabs sorted soonest first.
- FR-033 and the edge case "Badge overflow": `!` before the setup, `99+` and the tooltip, and
  that Close now and the setup do not count toward the badge (agent closes are tested), and the
  badge colours.
- FR-034: the exact default keys, the settings page when no shortcut is set, and its link to the
  shortcut settings.
- FR-036: the limit refusing decimals and values above 999 (0 is tested).
- FR-038: an automatic check, opening the popup or **Keep** ending the hold when nothing is due or
  the guard is off (Close now and Keep all are tested), and turning the guard off not ending the
  hold by itself.
- FR-040: **Keep** and **Always keep site** in the settings page's preview (the setup is tested),
  the 1-day preset, and the tab-group switch.
- FR-042: the warning before leaving the settings page with unsaved changes, and that changes do
  not apply before they are saved.
- FR-044: titles and addresses that contain markup stay plain text.
- FR-045 and the edge case "Broken site icons": no referrer, and the first letter as fallback.
- FR-046: the light and dark appearance.
- FR-047: the arrow keys between the popup's views.
- SC-007: the 6-second window for Undo after Close now.
- Edge case "Setup or settings page": the page's own tab never shows in its preview, and the
  setup does not close pinned, active or its own tabs whatever the page sends.
- Edge case "No last-viewed time from the browser".
