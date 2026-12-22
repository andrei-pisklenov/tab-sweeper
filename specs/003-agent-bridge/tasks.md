---

description: "Task list for the agent bridge (delivered in 1.3.0, written retroactively)"
---

# Tasks: Agent Bridge

**Input**: Design documents from `/specs/003-agent-bridge/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Included. Constitution IV requires a Playwright test for every behavior change; the test
tasks point to the tests that exist.

**Organization**: Tasks are grouped by user story. The feature was delivered in 1.3.0, so every
task is done.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)

## Path Conventions

Single repository: `extension/`, `agent/`, `scripts/` and `tests/` at the root (see plan.md).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The permission, the shared module and the package entries

- [X] T001 Add the `nativeMessaging` permission in extension/manifest.json (research R1)
- [X] T002 [P] Create agent/common.mjs with `HOST_NAME`, `DEFAULT_SOCKET` and `socketPath()`, `extensionId()` from the manifest key, and the frame codecs `encodeNative()`, `readNative()` and `readLines()`
- [X] T003 [P] Add the scripts `agent:install` and `agent:uninstall` and `"bin": "agent/tabs.mjs"` in package.json, and ignore `agent/launcher.sh` in .gitignore

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Registration, host, connection and request dispatch, which every story needs

- [X] T004 Write scripts/agent-install.mjs: the host manifest with data-model.md `Host registration.name`, `Host registration.description`, `Host registration.path`, `Host registration.type` and `Host registration.allowed_origins`, in the folder per browser and system (research R4), the launcher with node's full path (research R5), and the options of contracts/install.md
- [X] T005 Write agent/host.mjs: bind the socket with folder mode 0700 and socket mode 0600, remove a stale socket and wait about 3 seconds for a live one (research R8), send `hello` or `hostError` (data-model.md `Host control.type`, `Host control.socket`, `Host control.pid` and `Host control.error`), exit when stdin ends, and relay requests with its own IDs (research R14; data-model.md `Relayed request.id` and `Relayed request.request`), answering with the client's ID (data-model.md `Agent request.id` and `Agent answer.id`), per contracts/socket-protocol.md and contracts/native-messaging.md
- [X] T006 Add `connectBridge()` and `updateBridge()` in extension/background.js: one attempt at a time, wait for `hello`, `hostError` or a disconnect for at most 5 seconds (research R7), and write data-model.md `Bridge state.state`, `Bridge state.detail` and `Bridge state.at`
- [X] T007 Add `onBridgeMessage()` and the own-property lookup `ownHandler()` in extension/background.js, answering with data-model.md `Agent answer.ok` and `Agent answer.result` or `Agent answer.error`, and with `Unknown request "<type>"` for any other data-model.md `Agent request.type` (research R11). This task owns `ownHandler()`; the page messages of specs/001-tab-auto-close use it too (001 T056).
- [X] T008 Add data-model.md `Setting.agentAccess` to `DEFAULT_SETTINGS` and `normalizeSettings()` in extension/core.js, and `agentSettings()`, which every request calls, in extension/background.js
- [X] T009 [P] Add `installBridge()`, `tabsCli()`, `waitForBridge()`, `DOCK_ENV` and the `bridgeExt` fixture in tests/fixtures.mjs (research R6)
- [X] T010 Write the CLI frame in agent/tabs.mjs: argument parsing, the socket connection with a 15-second timeout, JSON output and the exit codes of contracts/cli.md

**Checkpoint**: The bridge connects, and an agent request reaches a handler in the worker.

---

## Phase 3: User Story 1 - An agent sees the tabs as Tab Sweeper sees them (Priority: P1) 🎯 MVP

**Goal**: `status` and `list` give an agent the rule and every tab with its status.

**Independent Test**: With the bridge set up, `status` and `list` match the open tabs and the
settings, and nothing changes in the browser.

### Tests for User Story 1

- [X] T011 [P] [US1] Test status and list (statuses, reasons, stripped and full URLs, `--due`) in "agents list, close, keep and restore tabs through the CLI" in tests/agent.spec.mjs. The same test checks the source-folder warning for specs/002-release-self-update (002 T021).
- [X] T012 [P] [US1] Test `agentUrl()` in "agent URLs leave out query, fragment and credentials" in tests/closing.spec.mjs

### Implementation for User Story 1

- [X] T013 [US1] Add `agentUrl()` for data-model.md `Tab.url` (research R10) in extension/core.js, and `agentTitle()` for data-model.md `Tab.title` in extension/background.js
- [X] T014 [US1] Add the `status` handler with the counts in extension/background.js, per contracts/cli.md (its source-folder warning is 002 T025)
- [X] T015 [US1] Add the `list` handler with data-model.md `Agent request.dueOnly` and `Agent request.fullUrls`, and `Tab.id`, `Tab.window`, `Tab.status`, `Tab.lastOpened`, `Tab.unusedFor`, `Tab.keptBecause` and `Tab.closesIn`, sorted as contracts/cli.md says, in extension/background.js
- [X] T016 [US1] Add the commands `status` and `list` with `--due` and `--full-urls` in agent/tabs.mjs

**Checkpoint**: An agent can answer "which tabs could I close?" without changing anything.

---

## Phase 4: User Story 2 - An agent closes the tabs the user agreed on (Priority: P1)

**Goal**: `close` closes the named tabs and refuses what Tab Sweeper keeps.

**Independent Test**: Close a mix of normal, pinned, active, kept-site and unknown IDs; only the
normal tabs close, with restore entries marked as closed by an agent.

### Tests for User Story 2

- [X] T017 [P] [US2] Test close before setup, close of a tab not due, the refusals with their reasons, reason `agent` in the restore list and the empty badge in "agents list, close, keep and restore tabs through the CLI" in tests/agent.spec.mjs

### Implementation for User Story 2

- [X] T018 [US2] Add the `close` handler in extension/background.js: `requestedIds()` for data-model.md `Agent request.tabIds`, the setup check, refusals from `protectionReason()` with `PROTECTION_LABELS`, `closeTabs(tabs, 'agent')` and `syncHeld()`
- [X] T019 [US2] Leave specs/001-tab-auto-close/data-model.md `Restore entry.reason` value `agent` out of the badge count in `closeTabs()` in extension/background.js
- [X] T020 [P] [US2] Show specs/001-tab-auto-close/data-model.md `Restore entry.reason` value `agent` as "Closed by an agent" in extension/popup.js
- [X] T021 [US2] Add the command `close` with numeric tab IDs in agent/tabs.mjs

**Checkpoint**: An agent can close the tabs the user agreed on, and every one can come back.

---

## Phase 5: User Story 3 - An agent keeps tabs and brings closed tabs back (Priority: P2)

**Goal**: `keep`, `closed` and `restore` work as Keep, the restore list and Restore in the popup.

**Independent Test**: Close a tab, find it with `closed` and a word, restore it, and check it is
open and off the list; keep an old tab and check that its countdown restarted.

### Tests for User Story 3

- [X] T022 [P] [US3] Test `closed` with and without words, `restore` with a known and an unknown ID, and `keep` with an open and an unknown ID in "agents list, close, keep and restore tabs through the CLI" in tests/agent.spec.mjs

### Implementation for User Story 3

- [X] T023 [US3] Add the `keep` handler with `keepTabs()`, `notOpen` and `syncHeld()` in extension/background.js
- [X] T024 [US3] Add the `closed` handler with the word filter of data-model.md `Agent request.search`, newest first, a limit from 1 to 200 (default 50, data-model.md `Agent request.limit`), and data-model.md `Restore entry.restoreId`, `Restore entry.title`, `Restore entry.url`, `Restore entry.closedAt` and `Restore entry.closedBy` in extension/background.js
- [X] T025 [US3] Add the `restore` handler for data-model.md `Agent request.restoreIds` with `restoreEntries()` and `notInList` in extension/background.js
- [X] T026 [US3] Add the commands `keep`, `closed` (with `--limit` and `--full-urls`) and `restore` in agent/tabs.mjs

**Checkpoint**: Agents can undo their closes and keep tabs.

---

## Phase 6: User Story 4 - The user sets up and controls agent access (Priority: P2)

**Goal**: The settings page shows the bridge state, and the setting turns agents on and off.

**Independent Test**: After the setup the card says "Connected"; off and save cuts agents off; on
and save connects again.

### Tests for User Story 4

- [X] T027 [P] [US4] Test the states, off, on again and quick toggling in "agent access: the settings page shows the state, and turning it off cuts agents off" in tests/agent.spec.mjs
- [X] T028 [P] [US4] Test the not-set-up hint in "without the host installed, the settings page says how to set it up" in tests/agent.spec.mjs
- [X] T029 [P] [US4] Test the default socket, its modes and the exit on stdin end in "the host serves the default socket in a private folder" in tests/agent.spec.mjs

### Implementation for User Story 4

- [X] T030 [US4] Add the card "Let AI agents manage tabs" with the switch for data-model.md `Setting.agentAccess` in extension/options.html
- [X] T031 [US4] Add `renderAgentStatus()` for data-model.md `Bridge state.state` and `Bridge state.detail`, and send `connectBridge` when the page opens or gets focus, in extension/options.js
- [X] T032 [US4] Connect when the worker starts, after each alarm, on a tab switch at most once a minute, when settings change, and on the `connectBridge` message (research R12) in extension/background.js

**Checkpoint**: The user sees and controls whether agents reach Tab Sweeper.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation and validation

- [X] T033 [P] Write the agent instructions "Helping the user with their tabs" in AGENTS.md (FR-025), imported by CLAUDE.md
- [X] T034 [P] Document the setup, the use and what agents can and cannot do in README.md, and the bridge security model and known limits in SECURITY.md
- [X] T035 [P] Record 1.3.0 and the Unreleased fixes (`file:` URLs, credentials, inherited request names) in CHANGELOG.md
- [X] T036 Run the quickstart.md validation: `yarn lint` and `yarn test`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup. Blocks all user stories.
- **User Stories (Phase 3 to 6)**: Depend on Foundational. They also rely on 001 (evaluation,
  `closeTabs()`, `keepTabs()`, `restoreEntries()`, `syncHeld()`) and 002 (fixed ID, warning).
- **Polish (Phase 7)**: After the stories.

### User Story Dependencies

- **US1 (P1)**: After Foundational; no dependency on other stories.
- **US2 (P1)**: After Foundational; uses the IDs that US1's `list` shows, but can be tested with
  IDs from the browser.
- **US3 (P2)**: After Foundational; `restore` needs entries, which any close creates (001 or US2).
- **US4 (P2)**: After Foundational; independent of the request handlers.

### Within Each User Story

- Tests, then the extension handler, then the CLI command.
- `extension/background.js` holds most handlers, so tasks in it run one after the other.

### Parallel Opportunities

- T002 and T003; T009 alongside T004 to T008.
- Test tasks of different stories ([P]) touch only the tests.
- T020 (popup) alongside the other US2 tasks; T033 to T035 together.

---

## Parallel Example: User Story 4

```bash
Task: "Test the states, off, on again and quick toggling in tests/agent.spec.mjs"
Task: "Test the not-set-up hint in tests/agent.spec.mjs"
Task: "Add the card 'Let AI agents manage tabs' in extension/options.html"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Setup and Foundational: the bridge connects.
2. US1: `status` and `list`, read-only.
3. Validate with tests/agent.spec.mjs before any closing is possible.

### Incremental Delivery

1. US1 (look) → US2 (close) → US3 (keep and undo) → US4 (control and state).
2. Each story adds a capability without changing the earlier ones.

---

## Notes

- Delivered in 1.3.0; the Unreleased fixes after it (T007's own-property lookup, T013's `href`-based
  addresses) are included.
- Every task is marked done because the code exists. `/speckit-converge` checks the code against
  this list.

---

## Phase 8: Convergence

- [X] T037 CRITICAL: Strip query, fragment and credentials from the address that stands in for a missing title in the `list`, `close` and `closed` answers (`agentTitle(e.tab.title || tabUrl(e.tab))` and restore entries stored with `title: tab.title || tabUrl(tab)` in extension/background.js), check whether Chrome reports the address as the title of a page without one, and add a test in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (contradicts)

---

## Phase 9: Convergence

- [X] T038 CRITICAL: Make `titleIsAddress()` in extension/background.js recognize the address in the form Chromium shows as the title of a page without one, so that `list`, `close` and `closed` no longer pass a query string, fragment or `data:` content to agents when that form differs from `tab.url`: percent-encoded spaces, letters, digits and non-ASCII UTF-8 in the path, query or fragment come decoded (`url_formatter::FormatUrl` with `UnescapeRule::SPACES`), and titles longer than Chromium's limit are cut in the middle (`kMaxTitleChars`); check this in the bundled Chromium, record it in research.md R15, and add a test with such addresses (for example `?q=caf%C3%A9&token=secret` and `?q=a%20b&token=secret`) in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (partial)

---

## Phase 10: Convergence

- [X] T039 CRITICAL: Make `titleIsAddress()` in extension/background.js recognize the address as Chromium displays it also when the title does not start with the host, so that `list`, `close` and `closed` stop passing the query to agents: checked in Chromium 159.0.8154.6, an untitled `file:` page is titled with its file name plus query and fragment, and two forms get through unchanged while `url` is stripped: a mixed-encoded query (spaces and non-ASCII decoded, reserved escapes such as `%26` kept; `x.html?q=a%20b&x=%26amp&token=secret` gives the title `x.html?q=a b&x=%26amp&token=secret`) and a title cut in the middle at Chromium's 4,096-character limit (a 5,037-character `x.html?token=secret&pad=…` address); record the `file:` title form and the 4,096 limit in research.md R15, and add both `file:` cases to "an untitled tab shows its address as title, and agents get that title without query, fragment and credentials" in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (partial)

---

## Phase 11: Convergence

- [X] T040 CRITICAL: Make `titleIsAddress()` in extension/background.js recognize a title that shows an earlier address of the tab, so that `list`, `close` and `closed` stop passing a removed query or fragment to agents: checked in Chromium 159.0.8154.6, an untitled page that removes its token from the address with `history.replaceState` (as OAuth callbacks and magic links do) keeps the old address as its title while `url` loses it (`https://login.stest/callback?strip&code=<token>&state=x` gives the `url` `https://login.stest/callback` and the title `login.stest/callback?strip&code=<token>&state=x`; an untitled `file:` page gives `strip.html?token=<token>`), and `titleIsAddress()` returns false as soon as the current address has no query and no fragment; the restore entry stores that title, so `closed` repeats it after the tab is gone; record this form in research.md R15, and add a web and a `file:` case to "an untitled tab shows its address as title, and agents get that title without query, fragment and credentials" in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (partial)
- [X] T041 CRITICAL: Make `titleIsAddress()` in extension/background.js compare the title without the directional marks that Chromium puts around a displayed address with right-to-left letters, so that `list`, `close` and `closed` stop passing the query or fragment to agents: checked in Chromium 159.0.8154.6, such a title starts with U+202A and ends with U+202C, so neither the host check nor the end check matches, and a title cut at 4,096 characters gets through when the address has only a fragment or its query does not start with a `key=value` pair (`https://rtl4.stest/%D7%A9#<token>` and `http://rtl5.test/%D7%A9?opaque&k=<token>`, each followed by 5,000 characters, reach agents, after a U+202A mark, as `rtl4.stest/ש#<token>…` and `rtl5.test/ש?opaque&k=<token>…`, cut at 300 characters); record the marks in research.md R15, and add such a case to the same test in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (partial)

---

## Phase 12: Code structure (no behavior change)

- [X] T042 Move the bridge connection (`connectBridge`, `updateBridge`, `onBridgeMessage`) to extension/worker/bridge.js, the request handlers (`agentHandlers`, `requestedIds`, `agentSettings`) to extension/worker/agent-requests.js, and the address and title rules for agents (`agentUrl` from extension/core.js, `agentTabTitle`, `titleIsAddress`, `cutAddressTail`) to extension/worker/agent-view.js, as part of the worker split (specs/001-tab-auto-close T063, research R13). Tasks above name the files as they were when they were done.

---

## Phase 13: Convergence

- [X] T043 CRITICAL: Make the title rules in extension/worker/agent-view.js cut the query and fragment from a title that shows an earlier address of the tab also when that address has a space in its path or file name, or a file name without a ".", so that `list`, `close` and `closed` stop passing a removed or replaced query or fragment to agents: `titleIsAddress()` returns false as soon as the current address has no query and no fragment, before its host check, and a `file:` address has no host to check, so a file title whose query differs from the current one is not matched either; such a title reaches only `cutAddressTail()`, whose pattern needs no space and a `.` or `/` before the first `?` or `#`; Chromium shows `%20` in the path as a space (research.md R15, T038), an internationalized host in Unicode (R15), and keeps the old address as the title after `history.replaceState` (T040), so an untitled `https://login.stest/call%20back?code=<token>` stripped to `https://login.stest/call%20back` would reach agents as `login.stest/call back?code=<token>` (on an internationalized host, for example `https://xn--bcher-kva.test/a%20b`, as `bücher.test/a b?code=<token>`), an untitled `file:///…/my%20report.html?token=<token>` whose query is removed or replaced as `my report.html?token=<token>`, and an untitled `file:///…/README?token=<token>` stripped to `file:///…/README` as `README?token=<token>` (`agentTabTitle()` returns each of these titles unchanged; the Chromium titles are inferred from R15, T038 and T040, not yet observed); check these forms in the bundled Chromium, record them in research.md R15 (its Limit paragraph excuses only a spaced title from another host; fix the internationalized-host form too, or record it there as a limit), and add a web case, a `file:` case with a space in the file name and a `file:` case with a file name without a "." to "an untitled tab shows its address as title, and agents get that title without query, fragment and credentials" in tests/agent.spec.mjs, keeping real titles such as "What is a tab? Docs" unchanged, per Constitution III, FR-013, SC-004 (partial)

---

## Phase 14: Convergence

- [X] T044 CRITICAL: Assert the tab counts of `status` (`tabs.open`, `tabs.due` and `tabs.kept`) in "agents list, close, keep and restore tabs through the CLI" in tests/agent.spec.mjs: the test checks every other `status` field but not these, and plan.md's Complexity Tracking does not list them as untested, per Constitution IV, FR-011, US1/AC1 (missing)
- [X] T045 CRITICAL: Assert the order of the `list` answer in tests/agent.spec.mjs (`due` tabs first, longest unused first; then `later` tabs, least time left first; then `kept` tabs, in the order contracts/cli.md gives) and its fields `window`, `lastOpened` and `unusedFor`: every `list` assertion goes through `byId()` or sorts the URLs, so the sort in extension/worker/agent-requests.js is checked nowhere, and Complexity Tracking does not list it, per Constitution IV, FR-012, US1/AC2 (missing)
- [X] T046 CRITICAL: Test that the popup shows a restore entry with reason `agent` as "Closed by an agent" (`CLOSE_REASONS.agent` in extension/popup.js), after an agent close in tests/agent.spec.mjs or with a stored entry in tests/ui.spec.mjs: the tests check only the stored reason `agent`, and Complexity Tracking does not list the label, per Constitution IV, FR-017, US2/AC4 (missing)
- [X] T047 CRITICAL: Test `closed` with two or more words in tests/agent.spec.mjs, so that only entries whose title or address contains every word come back and an entry with only one of the words does not: the test searches with one word only, and Complexity Tracking does not list the every-word rule, per Constitution IV, FR-019, US3/AC1 (missing)
- [X] T048 CRITICAL: Test that the settings page turns "Connected" without a browser restart when the bridge is registered after Chromium started: start without the host (the card says "Not set up on this computer"), register it with `installBridge()` in the running profile, then open or focus options.html and expect "Connected. Agents can use it now." and a working `status`; every bridge test registers the host before Chromium starts, so the connection attempt that extension/options.js asks for on open and focus is checked nowhere, and Complexity Tracking lists only the tab-switch and alarm triggers of FR-006, per Constitution IV, US4/AC2, SC-001, FR-006 (missing)
- [X] T049 CRITICAL: Assert in tests/agent.spec.mjs that `restore` reopens the tab in the background (the restored tab is not active, and the active tab stays the same): the test checks only that the address is open again, and Complexity Tracking does not list it (001's plan lists the same behavior of the shared `restoreEntries()` as untested, 001 FR-023), per Constitution IV, FR-020, US3/AC2 (missing)

---

## Phase 15: Convergence

- [X] T050 CRITICAL: Make `agentUrl()` and `titleIsAddress()` in extension/worker/agent-view.js apply their rules to the address inside a `view-source:` address, so that `list`, `close` and `closed` stop passing `user:password@` and `data:` content to agents: observed in `list` in the bundled Chromium 159 (headless), a tab opened on `view-source:http://user:pw@cred.test/x?q=1&token=secret#frag` reports that `url` without the fragment and the title `view-source:cred.test/x?q=1&token=secret`, and agents get `view-source:http://user:pw@cred.test/x` as both `url` and `title`, because the URL parser reads everything after `view-source:` as an opaque path, so `username` and `password` are empty and the credentials stay in `href`; a tab on `view-source:data:text/html,<p>…` reaches agents with its whole data content as `url` and `title` (FR-013 reduces `data:` and `blob:` addresses to their scheme); inferred from the code, not observed: `titleIsAddress()` checks `u.protocol` for `data:` and `blob:` only, so a `view-source:data:` title that is not exactly the tab's `url` (a decoded escape, or a cut at 4,096 characters) passes `cutAddressTail()` unchanged, and `close` and `closed` (the restore entry keeps the full address) go through the same functions as `list`; check these forms in the bundled Chromium, record them in research.md R10 and R15, and add a credentials case and a `view-source:data:` case to "agent URLs leave out query, fragment and credentials" and to the `list` answer in tests/agent.spec.mjs per Constitution III, FR-013, SC-004 (partial)

---

## Phase 16: Convergence

- [X] T051 Make `titleIsAddress()` in extension/worker/agent-view.js remove the direction marks before it checks whether a title starts with `data:` or `blob:` (and before it looks for the `view-source:` prefix of a title), so that `list`, `close` and `closed` stop passing the content of an untitled `data:` page to agents: the `data:`/`blob:` branch runs `title.startsWith(u.protocol)` on the raw title, and only the later checks use the title without `DIRECTION_MARKS`; Chromium decodes percent-encoded non-ASCII letters in the address it shows as the title of a page without one, and wraps a displayed address that has right-to-left letters in U+202A … U+202C (research.md R15, T038, T041), so an untitled `data:text/html,<p>%D7%A9%D7%9C%D7%95%D7%9D</p>` would be titled `data:text/html,<p>שלום</p>` between U+202A and U+202C, and a `view-source:` tab on it `view-source:data:text/html,<p>שלום</p>` between the same marks; checked in Node by loading extension/worker/agent-view.js: `agentTabTitle()` returns both titles unchanged, while FR-013 reduces `data:` and `blob:` addresses to their scheme (the Chromium titles are inferred from R15, not yet observed); check these forms in the bundled Chromium, record them in research.md R15, and add an untitled `data:` case and a `view-source:data:` case with right-to-left letters to "an untitled tab shows its address as title, and agents get that title without query, fragment and credentials" in tests/agent.spec.mjs per FR-013, Edge Cases (`data:` and `blob:` addresses) (partial)
- [X] T052 Print the usage after the problem for missing or non-numeric IDs in agent/tabs.mjs (`tabIds()` for `close` and `keep`, and the missing restore IDs of `restore`), as contracts/cli.md's exit-code table says for code 64 ("the problem, then the usage"): these three errors exit with 64 but print only the problem, while an unknown command, an unknown option and a missing option value print the problem followed by the usage, per plan: contracts/cli.md exit codes (T010), FR-024 (contradicts)

---

## Phase 17: Convergence

- [ ] T053 Make the bridge's state after `yarn agent:uninstall` match what the uninstall promises: `connectBridge()` in extension/worker/bridge.js returns at once while `bridgePort` is open (`if (bridgePort) return;`), and Chrome does not stop a running host when its manifest is deleted, so after `--uninstall` the settings card still says "Connected. Agents can use it now." and `tabs.mjs status` still exits 0 (observed in the bundled Chromium 159, headless, with `--dir`, `--launcher` and `--socket` as `installBridge()` uses them), while scripts/agent-install.mjs prints "Agent access in its settings shows "Not set up"", contracts/install.md says the page will show "Not set up" and quickstart.md step 6 says the card then says the bridge is not set up; the maintainer chooses between ending a connected bridge on uninstall and changing the message, contracts/install.md and quickstart step 6 to say the bridge keeps serving until Chrome restarts or "Let AI agents manage tabs" is turned off; either way add a test to tests/agent.spec.mjs that uninstalls with `--dir` while connected and checks the card and `status` per US4, FR-001, contracts/install.md (contradicts)
- [ ] T054 Make `tabIds()` in agent/tabs.mjs refuse an ID list that is empty after splitting on commas, with exit 64 and the usage, as `restore` already does: it checks `args.length` before the split, so `close ,` and `keep ,,` send `tabIds: []` and exit 1 ("Name at least one tab ID.") with a running bridge or 2 without one, instead of 64; add `close ,` to "the CLI prints the usage after every usage error" in tests/agent.spec.mjs per contracts/cli.md exit codes, T052 (contradicts)
- [ ] T055 Make `requestedIds()` in extension/worker/agent-requests.js stop dropping and coercing request values silently: `list.map(Number).filter(...)` turns `[812, "abc"]` and `[812, -3, 1.5]` into `[812]`, `[null]` into tab 0 and `[true]` into tab 1, so a raw socket client that mixes valid and invalid IDs gets nothing back for the invalid ones; report each value that is not a non-negative integer in `skipped` for `close` (for example "Not a tab ID.") and in `notOpen` for `keep`, and add a raw-socket test to tests/agent.spec.mjs per FR-015, FR-018, contracts/socket-protocol.md (partial)
- [ ] T056 Add a refused untitled tab whose address has a query (pinned, or on a kept site) to "an untitled tab shows its address as title, and agents get that title without query, fragment and credentials" in tests/agent.spec.mjs and assert that the `close` answer's `skipped[].title` comes without the query: agent-requests.js builds it with `agentTabTitle()` today, but no test asserts that field, so a change to `tab.title` would pass agents a query unnoticed per FR-013, SC-004, Constitution IV (partial)
- [X] T057 Add the `--help, -h` line to the usage text in agent/tabs.mjs, as contracts/cli.md shows it: the option works, but the usage's "Options:" lists only `--full-urls` and `--socket` per contracts/cli.md usage, FR-010 (partial)
- [ ] T058 Remove "the title of an untitled `data:` page" (FR-013) and "tab IDs that are not numbers" (edge cases) from the untested clauses in plan.md Complexity Tracking, because tests/agent.spec.mjs covers both since T051 and T052, and add "the CLI prints the usage after every usage error" to the test table in quickstart.md per Constitution IV, plan: Complexity Tracking (partial)
