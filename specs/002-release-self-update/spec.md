# Feature Specification: Release Copy and Self-Update

**Feature Branch**: `002-release-self-update`

**Created**: 2026-12-16

**Status**: Delivered in 1.1.0 to 1.3.0 (specified retroactively)

**Input**: User description: "Keep the extension a person uses every day apart from the code that
is being edited: a fixed extension identity, a release copy that the browser loads, a release
that reaches the browser without a click, and a guard with a warning when the browser loads the
source folder instead."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Work in progress never reaches the everyday extension (Priority: P1)

A developer edits Tab Sweeper while the same computer runs it every day. The browser loads a
separate release copy. Edits in the source folder change nothing in the running extension, its
popup or its settings page until the developer makes a release on purpose. `yarn release` runs the
checks first, and every release gives the copy its own version.

**Why this priority**: The browser reads the popup and the settings page from disk each time they
open. Without a separate copy, every half-finished edit would show up in the extension the person
relies on.

**Independent Test**: Make a release into an empty folder, make it again without changes, then
change, add and remove files in the source and release again. Check the versions and the files in
the release folder each time.

**Acceptance Scenarios**:

1. **Given** a source folder with version `1.3.0` and no release folder, **When** the developer
   makes a release, **Then** the release folder holds every source file unchanged, its manifest
   is the source manifest with version `1.3.0.1`, and the report names that version.
2. **Given** a release made from the current source, **When** the developer makes a release again
   without changes, **Then** the version stays the same and the report says nothing changed.
3. **Given** a release `1.3.0.1`, **When** a source file changes, a file is added, a file is
   removed, or only the manifest changes, **Then** each release gets the next number (`1.3.0.2`,
   `1.3.0.3`, ...) and a removed source file is gone from the release folder.
4. **Given** release `1.3.0.5`, **When** the source version changes to `1.3.1`, **Then** the next
   release is `1.3.1.1`.
5. **Given** the linter or a test fails, **When** the developer runs `yarn release`, **Then**
   nothing is copied.
6. **Given** a source manifest whose version is not three numbers, **When** the developer makes a
   release, **Then** the release stops with an error that asks for a three-part version.

---

### User Story 2 - The same extension whatever folder the browser loads (Priority: P1)

A person moves the project to another folder, or switches the browser from one copy to another.
Tab Sweeper keeps its identity, so its settings, restore list and timestamps stay.

**Why this priority**: The browser keeps an extension's data under its identity. If the identity
followed the folder path, a move would start a new, empty extension and lose the restore list.

**Independent Test**: Load the extension from a temporary folder and check that its identity is
the fixed one.

**Acceptance Scenarios**:

1. **Given** the extension is loaded from any folder, **When** the browser reports its identity,
   **Then** it is always `cbkiiddmghjkeknlaefiealdogfhkcbh`.
2. **Given** a copy loaded from the source folder, **When** the person loads the release folder
   over it, **Then** the extension's card is replaced in place and setup, settings and the restore
   list come through.

---

### User Story 3 - A new release arrives without a click (Priority: P2)

After a release, the running extension notices the new version on disk and reloads itself. It
waits while one of its own pages is open, so the person never loses a page they are using. The
reload is not a browser start: no startup check runs and all data stays. The settings page shows
the version that runs.

**Why this priority**: Without it, every release needs a manual reload in the browser's extension
page, and a person who forgets keeps running old code.

**Independent Test**: Load a release copy, make a new release, and check that the extension
reloads into the new code with the same browser session and data; repeat with the settings page
open, and again by only switching tabs.

**Acceptance Scenarios**:

1. **Given** a running release copy and a new release on disk, **When** the extension checks for
   a release and none of its pages is open, **Then** it reloads and runs the new version.
2. **Given** the settings page is open, **When** the extension checks for a release, **Then** it
   does not reload, the page stays open, and a later check reloads once the page is closed.
3. **Given** the extension reloaded itself, **When** the new code starts, **Then** it continues the
   same browser session: no startup check runs, and setup state, last check, settings, restore
   list and open tabs are unchanged.
4. **Given** a new release on disk and no check in the last minute, **When** the person switches
   tabs, **Then** the extension reloads into the new release.
5. **Given** a release copy runs, **When** the person opens the settings page, **Then** it shows
   "Tab Sweeper" and the running four-part version, and no source-folder warning.
6. **Given** the agent bridge is set up, **When** the extension reloads, **Then** agents reach the
   new version through the bridge again.

---

### User Story 4 - Loading the source folder by mistake is caught (Priority: P3)

A person loads the source folder instead of the release folder. That copy never reloads itself,
because the source changes while code is still being written. The setup and settings pages, and
agents, warn about it and say how to load the release folder.

**Why this priority**: It happened during the work on 1.3: an everyday browser loaded the source
folder, reloaded itself into unfinished code when the version changed, and kept running it.

**Independent Test**: Load a copy of the source folder, change its code and version, trigger a
release check and a tab switch, and check that the old code keeps running and the warning shows.

**Acceptance Scenarios**:

1. **Given** a copy loaded from the source folder, **When** its code and version change on disk
   and the extension checks for a release, **Then** it does not reload and keeps running the code
   it loaded.
2. **Given** that copy, **When** the person switches tabs, **Then** it does not reload either.
3. **Given** that copy, **When** the setup page or the settings page opens, **Then** a warning says
   that this copy is loaded from the source folder, does not update itself, and that loading the
   release folder replaces it and keeps settings and closed tabs.
4. **Given** that copy, **When** an agent asks for the status or the tab list, **Then** the answer
   carries the same warning.

### Edge Cases

- A release check runs while a release is still being written: the manifest is written last, so
  the check sees the old version, or cannot read the manifest and treats the copy as current. The
  next check sees the new version.
- The browser quits between a release and the reload: at its next start it reads the new manifest,
  so the versions match and no reload follows (not tested).
- A self-reload does not finish: a reload note older than 30 seconds is ignored, and the next start
  counts as a new browser session. A browser start less than 30 seconds after the note still counts
  as the same session: that start's check is skipped and the start time is not renewed. Tabs then
  close later, never earlier: the next periodic check does the work, and a restored tab whose
  last-opened time the browser reset is not recognized as restored, so it counts as opened then
  (not tested).
- The release number reaches the browser's limit for one version part (65535): the next release
  starts again at 1.
- Developer mode is off: the browser disables an unpacked extension that reloads itself. Loading
  unpacked needs Developer mode anyway.
- Both folders are loaded at the same time: they have the same identity, so this is not supported.
- A Tab Sweeper page is open for a long time: the reload waits; every later check tries again.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The project MUST keep the folder where code is edited (source folder) apart from the
  folder the browser loads for daily use (release folder). The release script
  (`scripts/release.mjs`) MUST be the only program that writes the release folder.
- **FR-002**: `yarn release` MUST run the linter and the full test suite first and MUST copy
  nothing when either fails. Run on its own, `node scripts/release.mjs` releases without these
  checks.
- **FR-003**: A release MUST copy every source file unchanged (hidden files, whose names start with
  a dot, excepted), except that the manifest gets the release version, and MUST remove files from
  the release folder that the source no longer has.
- **FR-004**: A release MUST replace files one at a time, so the release folder never disappears,
  and MUST write the manifest last, so a new version on disk means every other file is in place.
- **FR-005**: Every release that changes a file, adds or removes one, or changes the manifest MUST
  get its own version: the three-part source version plus a release number as a fourth part. The
  release number MUST start at 1 for a new source version and grow by one with each release.
- **FR-006**: A release without changes MUST keep the version and say that nothing changed.
- **FR-007**: A release MUST refuse a source version that is not three numbers.
- **FR-008**: A release MUST report the version and how many files it updated and removed, and
  that the browser picks it up when Tab Sweeper next wakes up, waiting while its pages are open.
- **FR-009**: The extension MUST have the same identity whatever folder it is loaded from.
- **FR-010**: A running release copy MUST check whether the version on disk is different from the
  one it runs when its background worker starts, after every periodic check, and on a tab switch
  at most once a minute.
- **FR-011**: When the version on disk is different, the release copy MUST reload itself, unless
  one of its own pages (popup, setup or settings page) is open; then it MUST wait for a later
  check.
- **FR-012**: A self-reload MUST continue the browser session: no startup check, and settings,
  restore list, timestamps and setup state kept. A reload note older than 30 seconds MUST NOT
  continue a session.
- **FR-013**: The extension MUST let a running agent-bridge connection attempt finish before it
  reloads itself (the bridge itself is specified in `specs/003-agent-bridge/`).
- **FR-014**: A copy whose version has three parts (the source folder) MUST NOT reload itself, also
  when its code or version changes on disk.
- **FR-015**: Such a copy MUST show a warning on the setup page and the settings page that tells
  the person to load the release folder (and to make a release first if it does not exist), and
  that this keeps settings and closed tabs.
- **FR-016**: Such a copy MUST add the same warning to the agents' status and tab-list answers.
- **FR-017**: The settings page MUST show the version that runs.

### Key Entities

- **Source folder**: where the code is edited (`extension/`). Its manifest version has three
  parts, for example `1.3.0`.
- **Release copy**: the folder the browser loads (`release/extension/`). Same files as the source,
  with a four-part version, for example `1.3.0.2`.
- **Release version**: source version plus release number. A different version on disk than the
  one running means a complete new release is waiting.
- **Self-reload note**: what a release copy records right before it reloads itself: when, the
  browser session start, and the versions it reloads from and to. The next start reads it once.
- **Source-folder warning**: one text, shown on the setup and settings pages and given to agents.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Edits in the source folder change nothing in the running release copy until the
  next release: in tests, the copy keeps running the code it loaded in every case.
- **SC-002**: A new release runs without any click in the browser, as soon as no Tab Sweeper page
  is open: at the first tab switch that comes at least a minute after the previous check, and at
  the latest at the next periodic check (at most 30 minutes later).
- **SC-003**: 100% of settings, restore list entries, timestamps and setup state survive a
  self-reload and a move of the project to another folder.
- **SC-004**: No open Tab Sweeper page is ever closed by a self-reload.
- **SC-005**: A release without changes leaves the version as it was in 100% of runs.
- **SC-006**: A person who loads the source folder sees the warning on the first page Tab Sweeper
  opens (the setup page).

## Assumptions

- The person loads Tab Sweeper unpacked, with Developer mode on. Chrome Web Store distribution is
  out of scope; the store would assign its own identity.
- Releases are made on the computer whose browser loads the release folder.
- One browser profile loads Tab Sweeper from one folder at a time.
- Periodic checks run every 30 minutes, as specified in `specs/001-tab-auto-close/`.
- If the browser quits between a release and the reload, it registers the new background worker
  at its next start because the version changed. This was not tested; the next release or the
  reload button in the browser's extension page fixes a copy that kept the old worker.
