---

description: "Task list for Tab Auto-Close (written after delivery; all tasks done)"
---

# Tasks: Tab Auto-Close

**Input**: Design documents from `/specs/001-tab-auto-close/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/runtime-messages.md

**Tests**: Included. The constitution (principle IV) requires a headless Playwright test for every
behavior change, so each story lists its tests first.

**Organization**: Tasks are grouped by user story. The feature shipped in 1.0.0 (stories 1 to 5
and 7), 1.1.0 (story 6, Restore all, All tabs) and Unreleased (the restore-entry fix), so every
task is done.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US7)

## Path Conventions

- Extension: `extension/` (loaded as it is, no build step)
- Tests: `tests/`; tooling at the repository root (see plan.md)

---

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Create the MV3 manifest with permissions `tabs`, `storage`, `alarms`, the popup, the options page opened in a tab, and the `_execute_action` shortcut in extension/manifest.json
- [X] T002 [P] Draw the 16/32/48/128 px icons without dependencies in scripts/generate-icons.mjs, output in extension/icons/
- [X] T003 [P] Configure Playwright (tests/*.spec.mjs, 4 workers, output in test-results/) in playwright.config.mjs
- [X] T004 [P] Configure ESLint with the shared top-level names of the plain scripts in eslint.config.mjs
- [X] T005 [P] Run lint and tests on Linux, and the tests on macOS on demand, in .github/workflows/ci.yml
- [X] T006 [P] Build the test fixtures: a local server for every host name, Chromium with `--load-extension` and `--host-resolver-rules`, and the `Ext` helper (`setOffset`, `skipSetup`, `createTab`, `runCheck`) in tests/fixtures.mjs

---

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T007 Implement the settings with defaults, `normalizeSettings`, `getSettings` and `saveSettings` in sync storage, per data-model.md Settings.days, Settings.keepAudible, Settings.keepGrouped, Settings.confirmLarge, Settings.confirmAbove and Settings.paused, in extension/core.js
- [X] T008 Implement `loadContext`: one read of local storage for the timestamps (data-model.md Last-opened record), `startupAt`, `setupDone` and the test-only `testTimeOffsetMs` in extension/core.js
- [X] T009 Implement `serialized` storage updates and session start detection (`initSession`, data-model.md `sessionStart`, `startupAt`) in extension/background.js
- [X] T010 [P] Implement `el()`, `icon()`, `faviconEl()` (no referrer, letter fallback), `send()` and `showToast()` in extension/ui-common.js
- [X] T011 [P] Write the shared light and dark styles in extension/ui.css and the icon licenses in extension/THIRD_PARTY_NOTICES.txt
- [X] T012 [P] Implement `formatDuration`, `describeDays`, `formatDays`, `plural` and `formatAgo` in extension/core.js

**Checkpoint**: settings, storage context and page helpers exist; stories can start.

---

## Phase 3: User Story 1 - Old tabs close on their own (Priority: P1) 🎯 MVP

**Goal**: tabs not opened for the set number of days close at the 30-minute check and at browser
start, never before the limit, never pinned or active tabs.

**Independent Test**: tests/closing.spec.mjs and tests/restart.spec.mjs.

### Tests for User Story 1

- [X] T013 [P] [US1] Test old tab closed and recent tab kept, decimal days, pinned kept, active tab kept in every window, nothing before setup, the 30-minute alarm, and Keep near the limit in tests/closing.spec.mjs
- [X] T014 [P] [US1] Test `lastAccessed` after a restart, the extension's own timestamps, and the startup check after session restore in tests/restart.spec.mjs

### Implementation for User Story 1

- [X] T015 [US1] Implement `lastOpenedAt` and `isRestoreReset` (2 minutes before, 30 seconds after the start) in extension/core.js (research R2)
- [X] T016 [US1] Implement the fixed keeps (pinned, active) in `protectionReason`, and `evaluateTabs`, `evaluateOpenTabs`, `computeDueTabs` in extension/core.js
- [X] T017 [US1] Write per-URL timestamps on `tabs.onActivated` and `tabs.onUpdated` in extension/background.js (data-model.md Last-opened record)
- [X] T018 [US1] Implement `reconcileTracking`: active tabs now, missing URLs from `lastAccessed`, pruning after the 10-minute grace in extension/background.js
- [X] T019 [US1] Implement `runCheck` / `runCheckNow` with reasons `alarm`, `startup`, `manual`, skipping before setup and while paused, and record data-model.md `lastCheck` in extension/background.js
- [X] T020 [US1] Create the `check` alarm (`ensureAlarm`), handle `onAlarm`, run the startup check for a new session, and register `onStartup` in extension/background.js
- [X] T021 [US1] Close the due tabs in `closeTabs` and drop the timestamps of URLs no longer open in extension/background.js

**Checkpoint**: old tabs close on their own; MVP.

---

## Phase 4: User Story 2 - Bring a closed tab back (Priority: P2)

**Goal**: every closed tab is in the restore list first and comes back with one click.

**Independent Test**: restore tests in tests/closing.spec.mjs and tests/ui.spec.mjs.

### Tests for User Story 2

- [X] T022 [P] [US2] Test that restore entries are saved before closing, the last 200 are kept, and a tab closed during a check does not cost the others their entries in tests/closing.spec.mjs
- [X] T023 [P] [US2] Test Restore, search, Clear list + Undo, Restore all, and Close now + Undo in tests/ui.spec.mjs

### Implementation for User Story 2

- [X] T024 [US2] Write the restore entries (data-model.md Restore entry.id, .batch, .reason, .closedAt, .title, .url, .favIconUrl) before closing in `closeTabs` and `addClosedEntries` in extension/background.js
- [X] T025 [US2] Close the rest one by one when `chrome.tabs.remove` stops at a missing tab, and drop the entries of tabs that stay open in extension/background.js (research R5)
- [X] T026 [US2] Implement `restoreEntries` (background tab in the last focused window, fresh countdown) and the `restore`, `clearClosed`, `putBackClosed` handlers in extension/background.js (contracts/runtime-messages.md)
- [X] T027 [US2] Build the Closed view: day groups, check blocks with Restore all, search, Clear list with Undo, and the Close now Undo toast in extension/popup.js and extension/popup.html

**Checkpoint**: nothing closes without a way back.

---

## Phase 5: User Story 3 - Set up and review before anything closes (Priority: P3)

**Goal**: the setup page opens on install, previews what would close, and turns Tab Sweeper on
only by a click.

**Independent Test**: the first-run test in tests/ui.spec.mjs and "nothing closes before the
first-run setup is done" in tests/closing.spec.mjs.

### Tests for User Story 3

- [X] T028 [P] [US3] Test the first run: setup opens, live preview, Always keep site, uncheck to keep, Enter does not turn it on, Undo in tests/ui.spec.mjs

### Implementation for User Story 3

- [X] T029 [US3] Open `options.html?setup=1` on install in `onInstalled` in extension/background.js
- [X] T030 [US3] Build setup mode: intro, live preview with checkboxes, Keep all / Close all, Always keep site, and a plain primary button in extension/options.js and extension/options.html (research R6)
- [X] T031 [US3] Implement `completeSetup`: keep unchecked tabs, set `setupDone`, close checked tabs except pinned, active and the sender's tab in extension/background.js
- [X] T032 [US3] Show the done screen with "Reopen the N tabs" in extension/options.js
- [X] T033 [US3] Show the setup card in the popup before setup in extension/popup.js and extension/popup.html

**Checkpoint**: a fresh install closes nothing until the user has reviewed it.

---

## Phase 6: User Story 4 - Keep the tabs and sites I need (Priority: P4)

**Goal**: audio, group and site keeps, and Keep for single tabs.

**Independent Test**: keep tests in tests/closing.spec.mjs.

### Tests for User Story 4

- [X] T034 [P] [US4] Test kept sites with subdomains, domain matching and normalization, the audio toggle and the group toggle in tests/closing.spec.mjs

### Implementation for User Story 4

- [X] T035 [US4] Implement `normalizeDomain`, `parseDomainList`, `hostOf` and `matchesDomainList` for data-model.md Settings.whitelist in extension/core.js (research R8)
- [X] T036 [US4] Add the configurable keeps (audio, group, kept site) to `protectionReason` in extension/core.js
- [X] T037 [US4] Implement `keepTabs` (fresh countdown) and the `keepTabs` handler in extension/background.js

**Checkpoint**: the user decides what else stays open.

---

## Phase 7: User Story 5 - See and act on what is due from the toolbar (Priority: P5)

**Goal**: popup with status, Due now, All tabs, Pause; badge; keyboard shortcut.

**Independent Test**: popup tests in tests/ui.spec.mjs.

### Tests for User Story 5

- [X] T038 [P] [US5] Test the popup status, next check, Keep, Close now, pause and resume, All tabs and the badge in tests/ui.spec.mjs, and the shortcut in tests/closing.spec.mjs

### Implementation for User Story 5

- [X] T039 [US5] Build the status card: rule, On/Paused, next check with the count at the alarm time, Pause/Resume in extension/popup.js
- [X] T040 [US5] Build Due now: oldest first, Keep, Close N tabs now, switch to a tab on click; re-render on tab and storage changes; switch views with the arrow keys in extension/popup.js
- [X] T041 [US5] Build All tabs: Due now, Closes later, Always kept with `PROTECTION_LABELS` in extension/popup.js and extension/core.js
- [X] T042 [US5] Choose the opening view (Due now when held, Closed after automatic closes) and reset the count with `popupOpened` in extension/popup.js and extension/background.js
- [X] T043 [US5] Implement `updateBadge` (`!`, `off`, held count, data-model.md `unseenClosed`, `99+`, tooltip) in extension/background.js
- [X] T044 [P] [US5] Style the popup in extension/popup.css

**Checkpoint**: everything due, closed or kept is visible from the toolbar.

---

## Phase 8: User Story 6 - Many tabs at once wait for my OK (Priority: P6)

**Goal**: an automatic check above the limit holds the tabs until Close now or Keep.

**Independent Test**: the large-batch tests in tests/closing.spec.mjs and tests/ui.spec.mjs.

### Tests for User Story 6

- [X] T045 [P] [US6] Test holding, keeping the hold below the limit, Close now, and the guard off in tests/closing.spec.mjs, and held tabs with Keep all in tests/ui.spec.mjs

### Implementation for User Story 6

- [X] T046 [US6] Implement `needsConfirmation` for data-model.md Settings.confirmLarge and Settings.confirmAbove in extension/core.js
- [X] T047 [US6] Hold in `runCheckNow` (data-model.md Hold.count, Hold.since) and end the hold on Close now in extension/background.js (research R7)
- [X] T048 [US6] Implement `syncHeld` after `popupOpened` and Keep in extension/background.js
- [X] T049 [US6] Show the held notice, Keep all and "N tabs wait for your OK" in extension/popup.js

**Checkpoint**: a long absence never closes a pile of tabs without an OK.

---

## Phase 9: User Story 7 - Change the settings with a live preview (Priority: P7)

**Goal**: settings page with presets, validation, live preview and explicit save.

**Independent Test**: the settings page test in tests/ui.spec.mjs.

### Tests for User Story 7

- [X] T050 [P] [US7] Test presets, decimal days, validation, site list normalization, pause, the large-batch fields, the shortcut and save in tests/ui.spec.mjs

### Implementation for User Story 7

- [X] T051 [US7] Build settings mode: presets, exact days with the `describeDays` hint and validation up to 3650, the guard limit (whole number 1 to 999, disabled while off) in extension/options.js and extension/options.html
- [X] T052 [US7] Show the live preview for the next check with Keep and Always keep site, without the page's own tab, in extension/options.js
- [X] T053 [US7] Save only on an explicit save, show the save status, warn before leaving with unsaved changes in extension/options.js
- [X] T054 [US7] Show the current shortcut and open chrome://extensions/shortcuts in extension/options.js
- [X] T055 [P] [US7] Style the setup and settings page in extension/options.css

**Checkpoint**: the rule can be changed safely later.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [X] T056 [P] Look up the page message handlers through `ownHandler`, the own-property lookup that specs/003-agent-bridge T007 owns, in extension/background.js (contracts/runtime-messages.md)
- [X] T057 [P] Keep tab titles and URLs out of `innerHTML` in extension/ui-common.js, extension/popup.js and extension/options.js
- [X] T058 Validate with quickstart.md: `yarn lint` and the three test files

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup; blocks all stories.
- **User stories (Phases 3 to 9)**: depend on Foundational. US1 comes first: every other story
  works on the tabs it evaluates and closes.
- **Polish (Phase 10)**: after the stories.

### User Story Dependencies

- **US1 (P1)**: after Foundational.
- **US2 (P2)**: builds on `closeTabs` from US1.
- **US3 (P3)**: uses `closeTabs` (US1) and `keepTabs` (US4 shares it).
- **US4 (P4)**: extends `protectionReason` from US1.
- **US5 (P5)**: shows the data of US1, US2 and US6.
- **US6 (P6)**: extends `runCheckNow` from US1.
- **US7 (P7)**: shares the form with US3.

### Within Each User Story

- Tests first, then core logic in extension/core.js, then the worker, then the pages.

### Parallel Opportunities

- T002 to T006 in Setup; T010 to T012 in Foundational.
- Test tasks marked [P] in each story.
- The popup (US5) and the settings page (US7) are separate files and can be built in parallel.

---

## Parallel Example: User Story 1

```bash
Task: "Test the closing rule in tests/closing.spec.mjs"
Task: "Test restart behavior in tests/restart.spec.mjs"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Setup and Foundational.
2. User Story 1: old tabs close on their own.
3. Validate with tests/closing.spec.mjs and tests/restart.spec.mjs.

### Incremental Delivery (as it happened)

1. 1.0.0: US1, US2 (restore list), US3, US4, US5, US7.
2. 1.1.0: US6 (large-batch guard), Restore all (US2), All tabs (US5).
3. Unreleased: restore entries kept when a tab closes during a check (T025).

---

## Notes

- [P] tasks = different files, no dependencies.
- Later changes to this feature edit this folder: spec.md first, then plan, research and tasks
  (new tasks are appended), as the constitution's Development Workflow says (living specs).

---

## Phase 11: Convergence

- [X] T059 CRITICAL: Stop a tab opened in the background within 30 seconds after a browser start from taking over an older leftover timestamp of its URL (the `isRestoreReset` branch of `tabs.onUpdated` in extension/background.js, `lastOpenedAt` in extension/core.js), so it cannot close before its own limit, with a test in tests/restart.spec.mjs per Constitution I (contradicts)

---

## Phase 12: Convergence

- [X] T060 Evaluate the settings page's live preview at the time of the next check (the `check` alarm's `scheduledTime`, never earlier than now), as the popup does for its next-check count, instead of at the current time: `computeDueTabs` without `at` in `refreshPreview` in extension/options.js misses the tabs that pass the limit before the next check, although the page says they "would close at the next check at HH:MM"; add a test in tests/ui.spec.mjs per FR-040 (partial)

---

## Phase 13: Convergence

- [X] T061 Keep the settings page's live preview on the time of the next check while the page stays open: `page.nextAt` is read from the `check` alarm only once, in `init()` in extension/options.js, so once that alarm has fired `refreshPreview()` evaluates at `Math.max(page.nextAt, Date.now())`, which is now again (the gap T060 closed), and the intro says "would close at the next check at HH:MM" with a time that has passed; read the alarm's `scheduledTime` again on every preview refresh and refresh the preview after each check (for example when `lastCheck` changes), with a test in tests/ui.spec.mjs per FR-040 (partial)

---

## Phase 14: Bug fix `incognito-tabs-stored`

- [X] T062 Keep Tab Sweeper out of incognito windows with `"incognito": "not_allowed"` in extension/manifest.json: in the default `spanning` mode, a person who allows the extension in incognito gets incognito addresses stored in the timestamps and the restore list on disk and shown to agents (.specify/bugs/incognito-tabs-stored/); record the check in research.md R9 and add a test in tests/closing.spec.mjs per FR-048

---

## Phase 15: Code structure (no behavior change)

- [X] T063 Split extension/background.js into classic scripts loaded with `importScripts`: extension/worker/tracking.js (the tab-event work as `trackActivation`, `trackNewUrl`, `trackRemoval`, plus `forgetIfGone` and `reconcileTracking`), extension/worker/checks.js (`runCheck`, `syncHeld`, `keepTabs`, `completeSetup`, `ensureAlarm`, `updateBadge`) and extension/worker/closing.js (`closeTabs`, the restore list, `restoreEntries`); background.js keeps the session start, `serialized()`, every event listener, the page messages and the start-up; eslint.config.mjs reads the shared names of every worker script; record the decision in research.md R13. Tasks above name the files as they were when they were done.

---

## Phase 16: Convergence

- [X] T064 Keep the popup's next-check line current while the popup stays open: the `chrome.storage.onChanged` listener in extension/popup.js reloads on sync, `closed`, `setupDone` and `held` changes but not on `lastCheck`, so after a check that closes nothing the status still shows "Next check HH:MM (in N min)" with a time that has passed; reload when `lastCheck` changes, as extension/options.js does since T061, and count the tabs for the next check at `Math.max(scheduledTime, now)`, as the settings page does since T060; add a test in tests/ui.spec.mjs per FR-028 (partial)
- [X] T065 Choose the popup's opening view from whether tabs still wait for an OK, not from the stored `held` key alone: extension/popup.js opens on Due now whenever `held` is stored, so with a hold whose tabs are no longer due (the user switched to or closed them before the next check) and `unseenClosed > 0` it opens on an empty Due now instead of Closed; decide after the first `load()` (for example with `heldActive()`), and add a test in tests/ui.spec.mjs per FR-032 (partial)

---

## Phase 17: Convergence

- [X] T066 Say in the settings page's preview when the next automatic check would hold the tabs instead of closing them: in settings mode, `renderPreview()` in extension/options.js says "With these settings, N tabs would close at the next check at HH:MM" and adds a note only for Pause, so with the large-batch guard on and N above `confirmAbove`, or with a `held` hold stored, it promises closes that the check will not make (it holds the tabs for an OK, FR-036, FR-037); decide with `needsConfirmation(n, draft, held)` on the draft settings and the stored `held`, as the popup's next-check line does, say that the tabs will wait for an OK in the toolbar popup, and refresh the preview when `held` changes too (Keep and the popup can end a hold without a check); add a test in tests/ui.spec.mjs per FR-040 (partial)

---

## Phase 18: Convergence

- [X] T067 Keep the settings page in step with settings changed outside it: `page.saved` is set only in `init()` and `save()` in extension/options.js, and its `chrome.storage.onChanged` listener reacts only to the local `lastCheck` and `held`, so after **Pause** in the toolbar popup (or a change synced from another device) the open page still shows the old values with "All changes saved", and the next **Save** of any field writes the whole stale draft back, `paused: false` included, which resumes automatic closing without **Resume**; on a `settings` change in sync storage, take the stored settings as `page.saved`, refill the fields the user has not changed (keep unsaved edits), and update the save status and the preview; add a test in tests/ui.spec.mjs (settings page open, pause through the popup, then change the days and save: the stored settings stay paused) per FR-035, FR-042 (contradicts)

---

## Phase 19: Convergence

- [X] T068 CRITICAL: Never close a tab whose restore entry did not fit in the restore list: `closeTabs` in extension/worker/closing.js writes an entry for every tab of the batch, `addClosedEntries` keeps only the newest 200 (`MAX_CLOSED_ENTRIES`), and then every tab is removed, so one batch of more than 200 tabs (setup's **Turn on and close N tabs** on a first run, **Close now** with that many due, an automatic check with the guard off or a limit above 200) closes the tabs past the 200th without a restore entry, and Undo, **Restore all** and **Reopen the N tabs** bring back only 200 (250 tabs through `closeTabs` with a stubbed Chrome: 250 closed, 200 entries); close only tabs whose entries are stored (for example at most 200 per batch, the rest at the next check) or keep the whole batch in the list, record the choice in spec.md and research.md, and add a test in tests/closing.spec.mjs per Constitution I, FR-020, FR-021, SC-003 (contradicts)
- [X] T069 Open the popup on **Closed**, not on **Due now**, when a stored hold ends because the large-batch guard is off: `heldActive()` in extension/popup.js counts a stored `held` as waiting whenever tabs are due, and the first `load()` reads `held` before `popupOpened`'s `syncHeld` removes it, so with the guard turned off after a hold and `unseenClosed > 0` the popup opens on Due now, and shows "N tabs wait for your OK" and the held notice until the reload that the removal triggers, although no tab waits any more; require `settings.confirmLarge` in `heldActive()` too, as `syncHeld` does, and add a test in tests/ui.spec.mjs per FR-032, FR-038 (partial)
- [X] T070 Drop a whole kept-site line that starts with `#`: `parseDomainList` in extension/core.js splits on commas before it drops comments, so the line `# old sites, b.test` keeps `b.test` as a kept site; drop comment lines before splitting on commas, and add the case to the domain normalization test in tests/closing.spec.mjs per FR-012 (partial)
