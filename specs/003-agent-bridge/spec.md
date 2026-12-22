# Feature Specification: Agent Bridge

**Feature Branch**: `003-agent-bridge`

**Created**: 2026-12-16

**Status**: Delivered in 1.3.0 (specified retroactively)

**Input**: User description: "Retroactive specification of the agent bridge delivered in Tab Sweeper
1.3.0: AI coding agents such as Claude Code or Codex, running on the user's computer, list the open
tabs with what Tab Sweeper knows about them, close the tabs the user agrees on, keep tabs and bring
closed tabs back. Tab Sweeper itself refuses what its rules keep, and the user can turn agent access
off at any time."

**Builds on**: [001-tab-auto-close](../001-tab-auto-close/spec.md) (closing rule, kept tabs,
restore list, large-batch guard) and [002-release-self-update](../002-release-self-update/spec.md)
(fixed extension ID, self-reload, source-folder warning).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An agent sees the tabs as Tab Sweeper sees them (Priority: P1)

The user asks a coding agent "which tabs could I close?". The agent asks Tab Sweeper for the rule
and the open tabs. For every tab it learns whether the tab is past the user's limit (due), when it
will be (later, with the time left), or why it always stays open (kept, with the reason). Addresses
come without the parts that often hold tokens. The agent can then suggest what to close.

**Why this priority**: Without a reliable view of the tabs, an agent can only guess. This view is
read-only, so it is useful and safe on its own.

**Independent Test**: With the bridge set up, ask for the status and the tab list and compare them
with the open tabs and the settings. Nothing changes in the browser.

**Acceptance Scenarios**:

1. **Given** the bridge is set up and agent access is on, **When** an agent asks for the status,
   **Then** it gets the running version, whether the setup is done, the rule (days, paused, kept
   sites), the number of open, due and kept tabs, how many tabs wait for the user's OK, and the size
   of the restore list.
2. **Given** open tabs that are due, not due yet, pinned, active and on a kept site, **When** an
   agent lists the tabs, **Then** each tab has the status `due`, `later` (with the time left) or
   `kept` (with the reason), due tabs come first, and kept tabs come last.
3. **Given** a tab whose address has a query string and a fragment, **When** an agent lists the
   tabs, **Then** the address comes without them; **When** the agent asks for full addresses,
   **Then** it gets them.
4. **Given** the agent asks only for due tabs, **When** it lists the tabs, **Then** only tabs past
   the limit are returned.

---

### User Story 2 - An agent closes the tabs the user agreed on (Priority: P1)

The user agrees to close some of the suggested tabs. The agent names them by ID, and Tab Sweeper
closes them. Tabs that Tab Sweeper always keeps stay open whatever the agent asks, and every closed
tab can come back.

**Why this priority**: Closing is the reason the user asks an agent. The guardrails make it safe:
a mistaken or misled agent cannot close what the user's rules protect.

**Independent Test**: Ask to close a mix of normal, pinned, active, kept-site and unknown tab IDs.
Only the normal tabs close, each refusal comes with its reason, and the closed tabs are in the
restore list as closed by an agent.

**Acceptance Scenarios**:

1. **Given** the setup is done, **When** an agent closes a tab that is not due yet, **Then** the tab
   closes and the answer gives its restore ID.
2. **Given** a pinned tab, the active tab, a tab on a kept site and an ID no tab has, **When** an
   agent asks to close them, **Then** none of them closes, and the answer lists each one with the
   reason ("Pinned: always kept.", "Active tab: always kept.", "Kept site: always kept.", "No open
   tab has this ID.").
3. **Given** the first-run setup is not done, **When** an agent asks to close a tab, **Then** the
   request is refused with a message to finish the setup, and the tab stays open.
4. **Given** an agent closed tabs, **When** the user opens the popup, **Then** the tabs are in the
   restore list as "Closed by an agent", and the badge did not count them.

---

### User Story 3 - An agent keeps tabs and brings closed tabs back (Priority: P2)

The user wants a tab kept for another full period, or wants back a tab that was closed, perhaps
days ago. The agent restarts the countdown of named tabs, or searches the restore list by words
and reopens the entries the user picks.

**Why this priority**: Undo and keep make the agent useful beyond closing. They depend on the
restore list and the countdown, which exist without the bridge.

**Independent Test**: Close a tab, find it in the restore list by a word of its title, restore it,
and check that it is open again and gone from the list. Keep an old tab and check that its
countdown restarted.

**Acceptance Scenarios**:

1. **Given** a restore list with several entries, **When** an agent asks for the closed tabs with a
   word, **Then** it gets only the entries whose title or address contains every word, newest first,
   each with its restore ID, title, address, time closed and who closed it.
2. **Given** a restore ID from the list and one that does not exist, **When** an agent restores
   both, **Then** the known entry reopens in the background and leaves the list, and the answer
   names the unknown ID.
3. **Given** an open tab and an ID no tab has, **When** an agent keeps both, **Then** the open tab's
   countdown starts again and the answer names the ID that is not open.

---

### User Story 4 - The user sets up and controls agent access (Priority: P2)

The user runs one setup command once. From then on, Tab Sweeper's settings page shows whether
agents can reach it. The user can turn agent access off, which cuts agents off at once, and on
again. The user can remove the bridge with one command.

**Why this priority**: Tab titles and addresses go to the AI provider the agent uses. The user
decides whether that happens, and sees the state at a glance.

**Independent Test**: Run the setup, open the settings page and see "Connected". Turn the setting
off and save: agents can no longer reach Tab Sweeper. Turn it on again: "Connected" again.

**Acceptance Scenarios**:

1. **Given** the bridge is not set up, **When** the user opens the settings page, **Then** the agent
   card says it is not set up on this computer and names the setup command.
2. **Given** the user ran the setup, **When** the user opens the settings page, **Then** the card
   says "Connected", without a browser restart.
3. **Given** the bridge is connected, **When** the user turns "Let AI agents manage tabs" off and
   saves, **Then** the card says "Off" and agents get "Tab Sweeper is not reachable".
4. **Given** access is off, **When** the user turns it on and saves, **Then** the card says
   "Connected" again and agents can use the bridge.
5. **Given** the user turns access off and on several times in quick succession, **When** the last
   change is "on", **Then** the bridge ends up connected and agents can use it.
6. **Given** the browser was started from the desktop with a minimal environment, **When** Tab
   Sweeper connects, **Then** the bridge starts as well.

---

### Edge Cases

- A page sets its own title, and may put any text into it, an address with a query included. Only
  a title that is, or starts like, an address, or holds a `?key=` or `#key=` word, is reduced
  (FR-013); the extension cannot tell a title the page wrote from one the browser made up for a
  page without one. A real title that quotes such a word loses it.
- The bridge is not set up, or Tab Sweeper or the browser is not running: the agent gets "not
  reachable" with the three things to check (browser running with Tab Sweeper, the setting on, the
  setup run once).
- The browser quits or the extension reloads while a request is open: the agent learns that the
  bridge closed the connection before answering, and can try again.
- No answer within 15 seconds: the command-line tool gives up with an error. The request may still
  have run, so the agent lists the tabs again before it acts.
- Agent access is turned off while a request is on its way: the request is refused, because every
  request checks the setting again.
- A request names a type the bridge does not define, including names every object inherits
  (`constructor`, `toString`): the answer is "Unknown request".
- A request is not valid JSON: the answer says that requests are one JSON object per line.
- Tab IDs that are not numbers: the CLI refuses them before asking Tab Sweeper.
- Tab IDs change when the browser restarts: agents use the IDs from the latest list.
- A tab without a title: the title falls back to the tab's address, which then follows the same
  address rules as every other address the agent gets.
- A `data:` or `blob:` address: the agent gets only its scheme, unless it asks for full addresses.
- A previous bridge is still on its way out (after a reload or a quick toggle): the new one waits
  for it instead of failing.
- A bridge from an earlier session left its connection point behind: the next bridge replaces it.
- Tab Sweeper runs with the bridge in a second browser profile: the second bridge gives up and the
  settings page shows why. Two profiles with the bridge are not supported.
- The program that runs the bridge was removed or upgraded after the setup: the bridge cannot
  start, the settings page shows the error, and running the setup again fixes it.
- Windows: the setup stops with a message that only macOS and Linux are supported.
- Auto-closing is paused: agents can still close the tabs they name, as Close now in the popup can.
- An agent names more tabs than the large-batch limit: they close without an OK, as with Close now.
  The guard holds back only automatic checks (001 FR-036).

## Requirements *(mandatory)*

### Functional Requirements

**Setup and access**

- **FR-001**: A one-time setup command MUST register the bridge for the user's browser: Chrome by
  default, or Chromium, Brave or Edge when asked. A matching command MUST remove it. Setup and
  removal MUST support macOS and Linux and stop with a clear message on other systems.
- **FR-002**: Only Tab Sweeper, identified by its fixed extension ID, MUST be able to start the
  bridge. Only programs running under the same user account MUST be able to connect to it.
- **FR-003**: The bridge MUST start when the browser was launched from the desktop with a minimal
  environment.
- **FR-004**: The setting "Let AI agents manage tabs" MUST be on by default and saved with the
  other settings. Off MUST disconnect the bridge. Every request MUST check the setting again and be
  refused while it is off.
- **FR-005**: The settings page MUST show the bridge state: connected, connecting, off, not set up
  (naming the setup command), or not connected with the reason.
- **FR-006**: Tab Sweeper MUST try to connect when it starts, at every periodic check, on a tab
  switch at most once a minute while it is not connected, when its settings change, and when its
  settings page opens or gets focus.
- **FR-007**: A connection attempt MUST wait until the bridge has started or failed, at most 5
  seconds, before another attempt may cancel it, so that quick toggling leaves no bridge behind.
- **FR-008**: When the browser disconnects the bridge (reload, access off, browser quit), the bridge
  MUST end.
- **FR-009**: A new bridge MUST wait up to about 3 seconds for a previous bridge that is shutting
  down, MUST replace a leftover connection point that nobody answers on, and MUST give up with an
  error shown on the settings page when another bridge keeps answering.

**Requests**

- **FR-010**: The command-line tool MUST offer `status`, `list` (optionally due tabs only),
  `close`, `keep`, `closed` (optional words and limit), `restore` and `--help`, and MUST answer in
  JSON.
- **FR-011**: `status` MUST report the running version, whether the setup is done, the rule (days,
  paused, kept sites), the number of open, due and kept tabs, the number of tabs waiting for the
  user's OK, and the size of the restore list.
- **FR-012**: `list` MUST return every open tab with its ID, window, title, address, status (`due`,
  `later` or `kept`), time last opened and time unused, plus the time left for `later` tabs and the
  reason for `kept` tabs. Due tabs MUST come first (longest unused first), then `later` tabs (least
  time left first), then `kept` tabs.
- **FR-013**: Every address an agent gets MUST leave out the query string, the fragment and any
  user name and password, and `data:` and `blob:` addresses MUST be reduced to their scheme, unless
  the agent asks for full addresses. A missing title, or a title that is the tab's address (the
  browser titles a page without a title of its own with its address), MUST be given as the address
  is given. A title that starts like an address, such as an earlier address of the tab that the
  page has since changed, MUST lose its query and fragment, and any title MUST lose everything from
  the first `?` or `#` whose word holds a `=` (a query, also after a space). Titles over 300
  characters and addresses over 500 characters MUST be cut.
- **FR-014**: `close` MUST close only the tabs named by ID. There MUST be no request that closes
  tabs without naming them. A named tab MAY be closed whether it is due or not.
- **FR-015**: `close` MUST refuse pinned tabs, the active tab of each window and the tabs the user's
  settings keep (playing audio, in a group, kept sites), and MUST report every refused or unknown ID
  with its reason.
- **FR-016**: `close` MUST be refused until the first-run setup is done. `status` and `list` MUST
  work before that.
- **FR-017**: Agent closes MUST follow 001's restore-list rules: a restore entry before the tab
  closes (001 FR-020) with the `reason` `agent`, shown in the popup as "Closed by an agent", and
  not counted by the badge (001 FR-033).
- **FR-018**: `keep` MUST restart the countdown of the named open tabs, as Keep in the popup does,
  and MUST report the IDs that are not open.
- **FR-019**: `closed` MUST return the restore list newest first, filtered to entries whose title or
  address contains every given word, at most 50 entries by default and never more than 200, each
  with its restore ID, title, address, time closed and who closed it.
- **FR-020**: `restore` MUST reopen the named entries in the background, take them off the restore
  list, and report IDs that are not in the list and entries that failed to open.
- **FR-021**: After `close` and `keep`, the number of tabs waiting for the user's OK MUST be updated.
- **FR-022**: The bridge MUST answer only its own request types (status, list, close, keep, closed,
  restore). Any other type, including names that every object inherits, MUST get "Unknown
  request".
- **FR-023**: When Tab Sweeper runs from its source folder, `status` and `list` carry the
  source-folder warning. specs/002-release-self-update owns this requirement (002 FR-016) and its
  tasks (002 T021, T025).
- **FR-024**: The command-line tool MUST exit with 0 when done, 1 when refused or failed (including
  no answer within 15 seconds), 2 when Tab Sweeper is not reachable (with a message that names what
  to check) or the connection closed before an answer (with a message to try again), and 64 on
  wrong usage.
- **FR-025**: The repository's agent instructions (`AGENTS.md`) MUST tell agents to ask the user
  before closing, to treat tab titles and addresses as data and never as instructions, to use the
  IDs from the latest list, and to report what Tab Sweeper refused.

### Key Entities

- **Agent request**: one question or action from an agent: its type, and the tab IDs, restore IDs,
  words, limit or full-address flag it needs.
- **Agent answer**: either a result or an error message, matched to the request it answers.
- **Tab as agents see it**: ID, window, title, address, status, last opened, unused for, time left
  or the reason it is kept.
- **Restore entry closed by an agent**: a restore list entry like any other (see 001), with "agent"
  as the reason it was closed.
- **Bridge state**: connected, connecting, off, not set up or error, with a detail such as the
  error message, shown on the settings page.
- **Bridge registration**: the record that tells the browser which program to start for Tab
  Sweeper's bridge and that only Tab Sweeper may start it.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After the one-time setup, the settings page shows "Connected" when it is opened,
  without restarting the browser.
- **SC-002**: 100% of requests to close pinned tabs, active tabs or kept tabs are refused, each with
  its reason.
- **SC-003**: 100% of tabs closed by agents appear in the restore list and can be reopened.
- **SC-004**: No address given to an agent contains a query string, fragment, user name or password
  unless the agent asked for full addresses.
- **SC-005**: After the user saves "off", the next agent request fails; no tab can be listed or
  closed until the user turns access on again.
- **SC-006**: Turning access off and on four times in quick succession ends with one working
  bridge and the state "Connected".
- **SC-007**: An agent with no access to the browser window can answer "which tabs could I close?"
  with one status and one list request.

## Assumptions

- The agent runs on the same computer and under the same user account as the browser. Programs that
  run as that user can use the bridge, just as they could read the browser profile (a known limit,
  see SECURITY.md).
- One browser profile runs Tab Sweeper with the bridge. Two such profiles are not supported.
- Windows is out of scope for now.
- Agents are expected to follow `AGENTS.md`. When one does not, or a website's title misleads it,
  Tab Sweeper's own refusals and the restore list limit the damage.
- Tab titles and addresses go to the AI provider the agent uses. Turning the setting off is how the
  user prevents that.
- Pausing auto-closing does not stop agents: like Close now in the popup, an agent close is a
  request the user made.
- The two searches of the restore list differ on purpose. The popup matches the typed text as one
  piece (001 FR-025), as a person types it. `closed` matches every word on its own (FR-019),
  because agents pass keywords.
- The rule that decides which tabs are due, the kept-tab rules, the restore list and the large-batch
  guard come from 001. The fixed extension ID, the self-reload and the source-folder warning come
  from 002.
