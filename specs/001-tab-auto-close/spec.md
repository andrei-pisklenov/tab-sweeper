# Feature Specification: Tab Auto-Close

**Feature Branch**: `001-tab-auto-close`

**Created**: 2026-12-16

**Status**: Delivered in 1.0.0 to 1.3.0 and Unreleased (specified retroactively)

**Input**: User description: "Close the tabs I have not opened for a number of days, without ever
losing one: every closed tab can come back. Nothing closes before I have set it up and seen what
would close. Some tabs always stay open, and I decide which others do. When many tabs are due at
once, they wait for my OK. A toolbar popup shows what is due, what closed and why a tab stays."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Old tabs close on their own (Priority: P1)

A person sets a number of days. Tabs they have not opened for longer than that close by themselves,
while the browser runs and right after it starts. A tab counts as opened when it becomes the tab the
person looks at. Restarting the browser does not make an old tab look new. Pinned tabs and the tab
the person is on in each window never close.

**Why this priority**: This is the product. Without it there is nothing else to configure, review
or restore.

**Independent Test**: Open tabs, let more than the set number of days pass, run a check and see
which tabs closed. Delivers value on its own: the tab bar stays short without any manual work.

**Acceptance Scenarios**:

1. **Given** a limit of 7 days, a tab last opened 7 days and 1.5 seconds ago and a tab opened
   3 seconds later, **When** a check runs, **Then** the first tab closes and the second stays open.
2. **Given** a limit of 0.01 days (14 min 24 s), **When** a check runs after 10 minutes, **Then**
   nothing closes; **When** a check runs after 15 minutes, **Then** the tab closes.
3. **Given** a pinned tab and an unpinned tab, both 30 days old, **When** a check runs, **Then**
   only the unpinned tab closes.
4. **Given** two windows, each with an old active tab and old background tabs, **When** a check
   runs, **Then** the active tab of each window stays open and the background tabs close.
5. **Given** a tab opened in the background and never looked at, **When** the browser restarts
   and the limit passes measured from when the tab was opened, **Then** the next check closes it,
   although the browser now reports it as freshly restored.
6. **Given** old tabs that session restore brought back, **When** the browser starts, **Then** a
   check runs right away and closes them (pinned tabs stay).
7. **Given** a tab the person kept 1.5 seconds before its limit, **When** a check runs, **Then**
   the tab stays open.

---

### User Story 2 - Bring a closed tab back (Priority: P2)

Every tab that closes goes to a restore list first. The person can find it by day or by searching,
reopen it, reopen everything one check closed, or undo a Close now. Clearing the list can be undone
too.

**Why this priority**: The promise that every closed tab can be reopened is what makes automatic closing acceptable.

**Independent Test**: Let a check close a few tabs, open the restore list, restore one, restore a
whole check, search, clear and undo. Delivers value on its own as a history of closed tabs.

**Acceptance Scenarios**:

1. **Given** 199 entries in the restore list, **When** a check closes two tabs, **Then** both are
   in the list before they close, with title, address, icon, time and cause, newest first, and the
   list holds 200 entries (the oldest one dropped).
2. **Given** three tabs where the person closes the middle one while a check is running, **When**
   the check closes the tabs, **Then** the other two close and keep their restore entries.
3. **Given** two closed tabs in the list, **When** the person searches "bet", **Then** only the
   matching tab shows; **When** they click **Restore**, **Then** the tab reopens in the background
   and leaves the list.
4. **Given** one check closed three tabs and a later check closed one, **When** the person opens
   the list, **Then** the three appear together as one block "time · Automatic check · 3 tabs"
   with **Restore all 3**, which reopens all three.
5. **Given** a restore list with entries, **When** the person clicks **Clear list** and then
   **Undo**, **Then** the entries are back.
6. **Given** two due tabs, **When** the person clicks **Close 2 tabs now** and then **Undo** in
   the message that follows, **Then** both tabs reopen.

---

### User Story 3 - Set up and review before anything closes (Priority: P3)

When Tab Sweeper is first installed, its setup page opens. The person picks the number of days and
what to keep, and sees the tabs that would close right away. They uncheck the tabs they want to
keep, or keep a whole site, and turn Tab Sweeper on with one click. Until then, nothing closes.

**Why this priority**: The first run is when the most tabs are old. Closing them without a review
would break trust on day one.

**Independent Test**: Install into a browser with old tabs, check that nothing closes, use the
setup page, and check that exactly the checked tabs closed. Delivers value on its own as a safe
first cleanup.

**Acceptance Scenarios**:

1. **Given** a fresh install, **When** the extension starts, **Then** the setup page opens by
   itself, and a check that runs before setup closes nothing.
2. **Given** three old tabs and one new tab, **When** the person changes the days from 7 to 3,
   **Then** the preview adds the new tab; back at 7, it leaves the preview again.
3. **Given** a previewed tab on a site, **When** the person clicks **Always keep site**, **Then**
   the site goes to the kept sites and the tab leaves the preview.
4. **Given** an unchecked tab, **When** the person presses Enter in the days field, **Then**
   nothing closes; **When** they click **Turn on and close N tabs**, **Then** exactly the checked
   tabs close, and the unchecked tab gets a fresh countdown.
5. **Given** the done screen after setup closed tabs, **When** the person clicks **Reopen the N
   tabs**, **Then** the tabs come back.

---

### User Story 4 - Keep the tabs and sites I need (Priority: P4)

Besides the fixed rules, the person decides that tabs playing audio, tabs in tab groups and tabs on
certain sites stay open. A kept site also keeps its subdomains. They can also keep a single tab,
which gives it a fresh countdown.

**Why this priority**: Some tabs are reference material that the person rarely switches to but
needs. Without keeps, auto-closing is too blunt for daily work.

**Independent Test**: Turn each keep on and off and run a check with old tabs of each kind.

**Acceptance Scenarios**:

1. **Given** the kept site `corp.test`, **When** a check runs over old tabs on `team.corp.test`,
   `corp.test`, `notcorp.test`, `corp.test.evil.test` and `example.test`, **Then** only the first
   two stay open.
2. **Given** the site list text "https://www.GitHub.com/foo", "*.atlassian.net",
   ".example.org:8080", "user@host.test/x", "# comment" and empty lines, **When** it is saved,
   **Then** the kept sites are `github.com`, `atlassian.net`, `example.org` and `host.test`.
3. **Given** an old tab playing audio, **When** a check runs with "Tabs playing audio" on, **Then**
   it stays; with the setting off, it closes.
4. **Given** an old tab in a tab group, **When** a check runs with "Tabs in tab groups" on,
   **Then** it stays; with the setting off, it closes.

---

### User Story 5 - See and act on what is due from the toolbar (Priority: P5)

A toolbar popup, also opened with a keyboard shortcut, shows the rule, when the next check runs and
how many tabs it will close. It lists the tabs due now, the restore list, and all open tabs with the
time each one has left or the reason it stays. The person can keep a tab, close the due tabs now,
or pause automatic closing. The toolbar icon carries a badge with what needs attention.

**Why this priority**: Automatic closing works without the popup; the popup adds control and
transparency.

**Independent Test**: Open the popup with due, counting and kept tabs, and check each view, Keep,
Close now, Pause and the badge.

**Acceptance Scenarios**:

1. **Given** three due tabs and a limit of 7 days, **When** the popup opens, **Then** it shows
   "On", "Closes tabs not opened for 7 days", "Next check HH:MM (in N min) · 3 tabs will close",
   and lists the three tabs with "site · 7 days ago".
2. **Given** a due tab, **When** the person clicks **Keep**, **Then** it leaves the list and gets
   a fresh countdown.
3. **Given** a fresh, a pinned, a grouped and a kept-site tab, **When** the person opens **All
   tabs**, **Then** it shows "Closes later · 1" with "in 7 days" and "Always kept · 4" with the
   reasons Pinned, In a group, Kept site and Active tab; 8 days later the fresh tab is "Due".
4. **Given** two tabs closed by an automatic check, **When** the popup is closed, **Then** the
   badge shows "2"; **When** the popup opens, **Then** it opens on **Closed** and the badge
   clears.
5. **Given** the popup, **When** the person clicks **Pause**, **Then** it shows "Paused", the
   badge shows "off", and automatic checks close nothing; **Close now** still works; **Resume**
   turns it back on.
6. **Given** the browser's extension shortcuts, **Then** Tab Sweeper has a shortcut that opens the
   popup.

---

### User Story 6 - Many tabs at once wait for my OK (Priority: P6)

After a vacation many tabs are due at the same time. If one automatic check would close more tabs
than the person's limit, it closes none. They wait in the popup until the person closes or keeps
them.

**Why this priority**: A protection for a rare moment, but the moment with the most to lose.

**Independent Test**: Set a low limit, make more tabs than that due, run checks, then use Keep all
or Close now.

**Acceptance Scenarios**:

1. **Given** a limit of 3 and five due tabs, **When** automatic checks run, **Then** nothing
   closes and the badge shows "5".
2. **Given** held tabs, **When** the person keeps or pins some so that two remain, **Then** later
   automatic checks still hold the two, and the badge shows "2".
3. **Given** held tabs, **When** the person clicks **Close N tabs now**, **Then** they close and
   the hold ends; **When** they click **Keep all** instead, **Then** all get a fresh countdown,
   the notice disappears and the badge clears.
4. **Given** up to the limit due, **When** a check runs, **Then** they close as usual; **Given**
   the guard is off, **Then** any number closes.

---

### User Story 7 - Change the settings with a live preview (Priority: P7)

A settings page shows the same choices as the setup, plus pause and the shortcut. A live preview
shows what the new settings would close at the next check. Changes apply only when saved.

**Why this priority**: Needed to change the rule later; the defaults work without it.

**Independent Test**: Change each setting, check the preview and the saved values, and try
invalid input.

**Acceptance Scenarios**:

1. **Given** a tab 8 days old and a limit of 7, **When** the person picks the 2-week preset,
   **Then** the preset shows as selected and the tab leaves the preview.
2. **Given** changed fields, **Then** the page says "Unsaved changes"; **When** they save, **Then**
   it says "Saved" and the site list shows the reduced domains.
3. **Given** the days field, **When** the person enters 0.01, **Then** the hint says "14 min 24 s";
   **When** they enter 0, **Then** an error shows and saving is blocked.
4. **Given** the guard limit, **When** the person enters 0, **Then** "Fix the number of tabs to
   save." shows; **When** the guard is off, **Then** the limit field is disabled and its value is
   kept.

---

### Edge Cases

- **Browser restart**: the browser resets its own "last viewed" time to the restore time for tabs
  that were never viewed and for each window's active tab. The countdown of a tab does not restart
  because of that.
- **Unsure which time is right**: the later time wins, so a tab closes later, never earlier.
- **Same address in several tabs**: they share one last-opened time, the most recent. A duplicate
  stays open longer, except a new background tab opened within about 30 seconds after a browser
  start on an address a restored tab shows: it takes over the restored tab's time (plan.md,
  Complexity Tracking).
- **Background tab right after a start**: a tab opened in the background within about 30 seconds
  after a browser start looks like a tab that session restore brought back. When its address was
  closed or left in a tab before the quit, the old time is already gone, so the tab counts from its
  own opening. One gap remains: an address whose tab closed together with its window still hands
  its old time to such a tab after the next start. That covers a window closed as a whole with the
  browser quit before the next check, and every quit while the browser's session restore is off,
  because then nothing comes back (plan.md, Complexity Tracking).
- **A tab closes while a check runs**: the other tabs still close and keep their restore entries.
  A tab that cannot be closed loses its restore entry, so the list never shows a tab as closed
  that is still open.
- **Setup or settings page**: the page's own tab never appears in its preview. Setup never closes
  pinned tabs, active tabs or its own tab, whatever the page sends.
- **Paused**: automatic checks and the startup check close nothing; Close now still closes.
- **Badge overflow**: counts above 99 show "99+".
- **Broken site icons**: an icon that is not a web or inline image, or fails to load, shows the
  first letter of the site instead.
- **No last-viewed time from the browser**: the stored time is used, or "now" if there is none.

## Requirements *(mandatory)*

### Functional Requirements

**Closing rule**

- **FR-001**: The system MUST close every tab whose last opening is more than the set number of
  days ago, unless a keep rule applies (FR-008 to FR-011).
- **FR-002**: The number of days MUST be a number greater than 0, decimals included. The default
  is 7. The setup and settings pages MUST also refuse more than 3650; the worker does not apply
  that cap.
- **FR-003**: The system MUST run a check every 30 minutes and once at every browser start. Time
  keeps counting while the browser is closed.
- **FR-004**: A tab MUST count as opened when it becomes the active tab of its window. A tab
  opened in the background counts from the moment it was opened.
- **FR-005**: A browser restart or session restore MUST NOT restart a tab's countdown. A tab that
  is opened anew right after a start MUST count from its own opening, also when a tab with the same
  address was closed or left before the browser quit.
- **FR-006**: When the browser's last-viewed time and Tab Sweeper's own record differ, the system
  MUST use the later one, so that a tab closes later, never earlier. The one exception is a
  browser time that session restore reset (FR-005): it is ignored.
- **FR-007**: Tabs with the same address MUST share one last-opened time, the most recent.

**Keeps**

- **FR-008**: Pinned tabs and the active tab of every window MUST never close. This is not
  configurable.
- **FR-009**: Tabs playing audio MUST stay open while "Tabs playing audio" is on (default on).
- **FR-010**: Tabs in tab groups MUST stay open while "Tabs in tab groups" is on (default on).
- **FR-011**: Tabs on a kept site MUST stay open. A kept site also keeps its subdomains; a domain
  that only ends in the same letters or contains it elsewhere does not match.
- **FR-012**: Kept-site input MUST be reduced to domains: one per line or comma, lower case,
  without scheme, credentials, path, port, a leading `*.` or `www.`; lines starting with `#` and
  duplicates are dropped.
- **FR-013**: For every open tab, the system MUST tell whether it is due, how long it has left, or
  why it is always kept: Pinned, Active tab, Playing audio, In a group or Kept site.

**First-run setup**

- **FR-014**: Nothing MUST close before the setup is finished: no automatic check, no startup
  check and no Close now.
- **FR-015**: On first install the system MUST open the setup page. It MUST offer the settings and
  preview the tabs that would close right away, updated live as the settings change.
- **FR-016**: In the setup preview every tab MUST have a checkbox, checked by default. Unchecked
  tabs stay open and get a fresh countdown. One button checks or unchecks all.
- **FR-017**: Only a click on the turn-on button MUST finish the setup. Enter in a field MUST NOT.
- **FR-018**: Finishing the setup MUST save the settings, close the checked tabs and offer to
  reopen them. It MUST NOT close pinned tabs, active tabs or the setup page itself.
- **FR-019**: **Always keep site** MUST add the tab's domain to the kept sites. It is offered for
  web pages only.

**Restore list**

- **FR-020**: Before a tab closes, the system MUST save a restore entry with its title, address,
  icon, closing time, the check it belongs to and the cause: automatic check, browser start, Close
  now, setup, or an agent (see specs/003-agent-bridge).
- **FR-021**: The restore list MUST hold the newest 200 entries, newest first. One close of more
  than 200 tabs MUST keep an entry for each of them; the next close trims the list to 200 again.
- **FR-022**: If one tab of a check is already gone, the others MUST still close and keep their
  entries. A tab that cannot be closed MUST lose its entry.
- **FR-023**: **Restore** MUST reopen the tab in the background of the last focused window, take
  it off the list and give it a fresh countdown.
- **FR-024**: The list MUST be grouped by day (Today, Yesterday, then the date). Tabs closed by one
  check MUST stay together, with **Restore all**.
- **FR-025**: Search MUST show the entries whose title or address contains the text, ignoring
  case. While searching, the check groups split into single rows.
- **FR-026**: **Clear list** MUST empty the list and offer **Undo**.
- **FR-027**: **Close now** MUST offer **Undo**, and the setup's done screen MUST offer to reopen
  what it closed.

**Toolbar popup and badge**

- **FR-028**: The popup MUST show the rule, On or Paused, and a Pause or Resume button. When on,
  it MUST show the time of the next check and what it will do (close N tabs, ask first, or
  nothing), or that tabs wait for an OK; when paused, that automatic closing is paused. The popup
  MUST stay current while open, as tabs and settings change.
- **FR-029**: **Due now** MUST list the due tabs, oldest first, each with **Keep**, plus **Close N
  tabs now**. Clicking a tab switches to it, which restarts its countdown.
- **FR-030**: **Close now** MUST close every due tab right away, also while paused and also above
  the large-batch limit.
- **FR-031**: **All tabs** MUST group the open tabs into Due now, Closes later (with the time left,
  soonest first) and Always kept (with the reason).
- **FR-032**: The popup MUST open on **Due now** when tabs wait for an OK. Otherwise it MUST open
  on **Closed** when automatic checks closed tabs since it was last opened.
- **FR-033**: The badge MUST show `!` (orange) before setup, `off` (gray) while paused, the number
  of tabs waiting for an OK (orange), or the number of tabs closed by automatic checks since the
  popup was last opened (blue). Opening the popup MUST reset that count. Close now, setup and
  agents do not count. The icon's tooltip MUST state the rule or the current state.
- **FR-034**: A keyboard shortcut MUST open the popup: Ctrl+Shift+S on a Mac, Alt+Shift+S on
  Windows and Linux. The settings page MUST show the current shortcut, or that none is set, and
  link to the browser's shortcut settings.
- **FR-035**: **Pause** MUST stop automatic checks until **Resume**.

**Large-batch guard**

- **FR-036**: When an automatic check would close more tabs than the limit (default on, 10; a
  whole number from 1 to 999), it MUST close none and hold them for the user's OK.
- **FR-037**: While tabs are held, automatic checks MUST keep holding, even when fewer than the
  limit are left.
- **FR-038**: The hold MUST end with **Close now**. When the popup opens and after Keep, the held
  count MUST be updated, and the hold MUST end if no tab is due any more or the guard is off. An
  automatic check ends the hold too when nothing is due or the guard is off; then the due tabs
  close. Turning the guard off does not end the hold by itself, before one of these steps.
- **FR-039**: With the guard off, a check MUST close any number of tabs. The limit MUST be kept
  while the guard is off.

**Settings page**

- **FR-040**: The settings page MUST offer presets (1 day, 3 days, 1 week, 2 weeks, 30 days), an
  exact number of days, the large-batch guard, the audio and group keeps, the site list, Pause and
  the shortcut, and a live preview of what would close at the next check, with **Keep** and
  **Always keep site**.
- **FR-041**: Invalid input MUST show an error and block saving. The days hint MUST show the exact
  length of the setting, for example "14 min 24 s" for 0.01.
- **FR-042**: Changes MUST apply only when saved. The page MUST show "Unsaved changes", "Saved" or
  "All changes saved", and warn before it is left with unsaved changes.
- **FR-043**: Settings MUST follow the user's browser account to other devices when browser sync
  is on. The restore list and the last-opened times MUST stay on this computer.

**Display**

- **FR-044**: Tab titles and addresses MUST be shown as plain text, never interpreted as markup.
- **FR-045**: Site icons MUST load without telling the site which page asked for them. Other icon
  addresses, and icons that fail to load, show the site's first letter.
- **FR-046**: The popup and the pages MUST follow the system's light or dark appearance.
- **FR-047**: The popup's three views MUST be reachable with the arrow keys as well as by click.

**Private windows**

- **FR-048**: Tab Sweeper MUST NOT run in incognito windows, even when the person tries to allow
  it there. No incognito tab may be tracked, closed, stored in the restore list or shown to agents.

### Key Entities

- **Settings**: days, kept sites, keep audio, keep groups, large-batch guard on/off and limit,
  paused, and agent access (see specs/003-agent-bridge). Synced with the browser account.
- **Last-opened record**: one time per tab address, kept on this computer. Written when a tab
  becomes active, when an address shows up in a background tab, at every check, on Keep and on
  Restore; dropped when the last tab with that address closes.
- **Restore entry**: one closed tab: title, address, icon, closing time, cause, and the check it
  belongs to.
- **Hold**: the tabs an automatic check held back: how many, and since when.
- **Browser session start**: the time the current browser session began, used to recognize times
  that session restore reset.
- **Last check**: when the last check ran, why, and what it did.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Unless automatic closing is paused or the tab waits for an OK, a due tab closes at
  most 30 minutes after it passes the limit while the browser runs, or at the next browser start;
  never before the limit.
- **SC-002**: Across the automated tests, zero pinned tabs, active tabs, setup-page tabs or tabs
  kept by the user's settings close in a check.
- **SC-003**: Every tab that Tab Sweeper closes is in the restore list before it closes, and comes
  back with one click.
- **SC-004**: A tab opened in the background and never viewed closes once the limit has passed
  since it was opened, even when the browser restarts in between.
- **SC-005**: Before setup, zero tabs close; the setup page lists every tab that would close
  before the person turns Tab Sweeper on.
- **SC-006**: After any absence, no automatic check closes more tabs than the person's limit
  without an OK.
- **SC-007**: All tabs closed by one check come back with one click, and Close now can be undone
  for 6 seconds.

## Assumptions

- Desktop Chrome 121 or later, or another Chromium-based browser (Chromium, Brave, Edge), with one
  profile using Tab Sweeper.
- "Opened" means that the tab became the tab the person looks at in its window. Reading a tab
  without switching to it does not count.
- Session restore brings tabs back with their addresses; tab identities change at every start.
- Browser sync is the only way settings leave the computer. There is no server.
- Automated tests can shift Tab Sweeper's clock forward to simulate old tabs. No user interface
  can.
- Out of scope here: the fixed extension identity, the release copy, self-updates, the source-folder
  warning and the version shown on the settings page (see specs/002-release-self-update); the agent
  bridge, its settings card and agent-closed tabs (see specs/003-agent-bridge).
