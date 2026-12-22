---

description: "Task list for Release Copy and Self-Update (delivered in 1.1 to 1.3)"
---

# Tasks: Release Copy and Self-Update

**Input**: Design documents from `/specs/002-release-self-update/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Included. Constitution Principle IV requires a headless test for every behavior change.

**Organization**: Tasks are grouped by user story. The feature was built before this task list
was written, so every task is marked done and points to the code that delivers it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)

## Path Conventions

Single project: `extension/` (loaded by Chrome as is), `scripts/`, `tests/` at the repository
root. See plan.md.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Keep the release copy out of git

- [X] T001 Ignore the release folder (`release/`) in .gitignore

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: What US3 and US4 both need: telling a release copy from the source folder, and tests
that load a copy from any folder with Developer mode on

- [X] T002 Add `isReleaseCopy(version)` (four-part version test, per data-model.md
  ReleaseManifest.version) in extension/core.js
- [X] T003 [P] Add the `extPath` option to `launch()` and add `enableDeveloperMode()` (through
  `chrome.developerPrivate`) in tests/fixtures.mjs

**Checkpoint**: The worker and the pages can ask which kind of copy runs; tests can load a release
folder or a copy of the source folder.

---

## Phase 3: User Story 1 - Work in progress never reaches the everyday extension (Priority: P1) 🎯 MVP

**Goal**: `yarn release` checks the code, then copies `extension/` to `release/extension/` with its
own version.

**Independent Test**: Release into a temporary folder, release again unchanged, then change, add
and remove files and change the source version; check versions and files each time.

### Tests for User Story 1

- [X] T004 [US1] Test numbering, unchanged releases, byte-for-byte copies, removed files, a
  manifest-only change and a new source version in tests/release.spec.mjs ("the release script
  numbers releases and skips unchanged ones")

### Implementation for User Story 1

- [X] T005 [US1] Read the source manifest and refuse a version that is not three numbers (per
  data-model.md SourceManifest.version) in scripts/release.mjs
- [X] T006 [US1] Copy files one by one, only when their bytes differ, skip names that start with a
  dot, and remove files the source no longer has (per data-model.md ReleaseFolder) in
  scripts/release.mjs
- [X] T007 [US1] Work out the release number and the unchanged case, and write manifest.json last
  (per data-model.md ReleaseManifest.version) in scripts/release.mjs
- [X] T008 [US1] Print the result lines per contracts/release-command.md in scripts/release.mjs
- [X] T009 [US1] Add the `release` script that runs `eslint .`, `playwright test`, then
  `node scripts/release.mjs` in package.json

**Checkpoint**: A release folder can be made and loaded; edits in `extension/` stay out of it.

---

## Phase 4: User Story 2 - The same extension whatever folder the browser loads (Priority: P1)

**Goal**: A fixed extension ID, so data survives moves and folder switches.

**Independent Test**: Load the extension from a temporary folder and check its ID.

### Tests for User Story 2

- [X] T010 [P] [US2] Test that the ID is `cbkiiddmghjkeknlaefiealdogfhkcbh` in
  tests/closing.spec.mjs ("the manifest key fixes the extension ID, and the popup has a keyboard
  shortcut")

### Implementation for User Story 2

- [X] T011 [US2] Add the public `key` (per data-model.md SourceManifest.key) to
  extension/manifest.json

**Checkpoint**: Any folder loads the same extension with the same data.

---

## Phase 5: User Story 3 - A new release arrives without a click (Priority: P2)

**Goal**: A running release copy reloads itself into a new release, keeps the session and data,
and never closes an open Tab Sweeper page.

**Independent Test**: Load a release copy, release again with the settings page open, then closed,
then by a tab switch only; check code version, session and data after each reload.

### Tests for User Story 3

- [X] T012 [US3] Test the reload, waiting while the settings page is open, the kept session and
  data, the bridge answering with the new version, and the pickup on a tab switch in
  tests/release.spec.mjs ("a new release reloads the extension by itself, but not while one of its
  pages is open")

### Implementation for User Story 3

- [X] T013 [US3] Add `checkForRelease()`: compare `chrome.runtime.getManifest().version` with the
  version of `manifest.json` fetched from disk, return "current" when equal or unreadable, in
  extension/background.js
- [X] T014 [US3] Return "waiting" while `chrome.runtime.getContexts()` lists a `TAB` or `POPUP` in
  `checkForRelease()` in extension/background.js
- [X] T015 [US3] Await a running bridge connection attempt (`bridgeTask`) before reloading in
  `checkForRelease()` in extension/background.js
- [X] T016 [US3] Write the reload note (per data-model.md SelfReloadNote.at,
  SelfReloadNote.sessionStart, SelfReloadNote.from, SelfReloadNote.to), then call
  `chrome.runtime.reload()` in extension/background.js
- [X] T017 [US3] Take the session over from a reload note younger than `SELF_RELOAD_MAX_MS`
  (30 s, per data-model.md SelfReloadNote.at and SelfReloadNote.sessionStart) and remove the note in
  `initSession()` in extension/background.js
- [X] T018 [US3] Run `checkForRelease()` on worker start, after every `check` alarm, and on
  `tabs.onActivated` at most once per `RELEASE_CHECK_INTERVAL_MS` (60 s) in
  extension/background.js
- [X] T019 [P] [US3] Show `Tab Sweeper <version>` in `#versionText` on the settings page in
  extension/options.html, extension/options.js and extension/options.css

**Checkpoint**: A release reaches the running extension without a click.

---

## Phase 6: User Story 4 - Loading the source folder by mistake is caught (Priority: P3)

**Goal**: A copy loaded from `extension/` never reloads itself and warns people and agents.

**Independent Test**: Load a copy of `extension/`, change its code and version, trigger a release
check and a tab switch; the old code keeps running and the warning shows.

### Tests for User Story 4

- [X] T020 [P] [US4] Test that a source-folder copy returns "source", does not reload on a check or
  a tab switch, and shows the warning on the setup and settings pages, in tests/release.spec.mjs
  ("a copy loaded from the source folder never reloads itself, and the setup and settings say so")
- [X] T021 [P] [US4] Test the `warning` field in `status` and `list` in tests/agent.spec.mjs
  ("agents list, close, keep and restore tabs through the CLI"). This feature owns the warning;
  specs/003-agent-bridge references it.

### Implementation for User Story 4

- [X] T022 [US4] Return "source" before any other step when `isReleaseCopy()` is false in
  `checkForRelease()` in extension/background.js
- [X] T023 [P] [US4] Add the `SOURCE_COPY_WARNING` text in extension/core.js
- [X] T024 [P] [US4] Add the `#sourceWarning` card, shown on the setup and settings pages when
  `isReleaseCopy()` is false, in extension/options.html, extension/options.js and
  extension/options.css
- [X] T025 [US4] Add `warning` to the `status` and `list` answers when `isReleaseCopy()` is false
  per contracts/release-check.md in extension/background.js (the handlers themselves belong to
  specs/003-agent-bridge)

**Checkpoint**: The 1.3 incident cannot repeat: unfinished code is never reloaded into a running
copy.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T026 [P] Describe install, updating, the fixed ID and the source-folder warning for users in
  README.md
- [X] T027 [P] Record 1.1, 1.2 and the 1.3 guard in CHANGELOG.md
- [X] T028 [P] Record the decisions and Chrome findings in
  specs/002-release-self-update/research.md
- [X] T029 Run the quickstart.md validation (specs/002-release-self-update/quickstart.md)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup; blocks US3 and US4.
- **US1 and US2**: need only Setup; independent of each other.
- **US3**: needs Phase 2 and a release folder from US1 to test against.
- **US4**: needs Phase 2; independent of US3 except that both edit `checkForRelease()`.
- **Polish**: after the stories.

### Within Each User Story

- Tests first, then the implementation they cover.
- In `extension/background.js`, the `checkForRelease()` tasks (T013 to T016, T022) touch one
  function and run in order.

### Parallel Opportunities

- T003 runs alongside T002.
- US1 (scripts/release.mjs, package.json) and US2 (extension/manifest.json) touch different files.
- T019, T023 and T024 touch the pages and core.js, apart from the worker tasks.

---

## Parallel Example: User Story 4

```bash
Task: "Test the source-folder guard in tests/release.spec.mjs"
Task: "Test the warning field in tests/agent.spec.mjs"
Task: "Add SOURCE_COPY_WARNING in extension/core.js"
Task: "Add the #sourceWarning card in extension/options.html, options.js, options.css"
```

---

## Implementation Strategy

### MVP First

1. Phase 1, then US1: a release folder that only `scripts/release.mjs` writes; `yarn release` runs
   lint and tests before it (version 1.1).
2. US2: the fixed ID, so switching to the release folder keeps the data (version 1.1).

### Incremental Delivery

1. US3: self-reload (version 1.2).
2. US4: source-folder guard and warning (version 1.3, after the incident).

---

## Notes

- Every task above was delivered before this list was written; `/speckit-converge` checks the code
  against it.
- Commit after each task or logical group.

---

## Phase 8: Convergence

- [X] T030 Check for open Tab Sweeper pages again right before writing the reload note and calling `chrome.runtime.reload()` in `checkForRelease()` in extension/background.js: today `chrome.runtime.getContexts()` runs before the function awaits `ready`, a running bridge connection attempt (up to 5 seconds per attempt) and two storage calls, so a popup or settings page opened in that time is closed by the reload; update the order in data-model.md and contracts/release-check.md, and add a test in tests/release.spec.mjs that opens the settings page while a bridge attempt is still running, per FR-011, SC-004 (partial)

---

## Phase 9: Code structure (no behavior change)

- [X] T031 Move `checkForRelease()` and its constants from extension/background.js to extension/worker/release.js, and `SOURCE_COPY_WARNING` from extension/core.js to extension/worker/agent-requests.js, as part of the worker split (specs/001-tab-auto-close T063, research R13). Tasks above name the files as they were when they were done.
