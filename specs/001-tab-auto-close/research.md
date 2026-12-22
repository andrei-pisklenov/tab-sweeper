# Research: Tab Auto-Close

Decisions behind [spec.md](./spec.md), the findings they rest on, and how each finding was
checked. Written after the feature shipped; the code in `extension/` is the reference.

## R1. `lastAccessed` survives a browser restart only for some tabs

**Finding**: Chrome keeps `tab.lastAccessed` across a restart only for tabs that were activated at
least once. Checked with Playwright 1.65 and its bundled Chromium 158.0.8127.18, headless, with a
persistent profile. The browser was closed normally and started again with `--restore-last-session`
(the same mechanism as "Continue where you left off"). Test: `tests/restart.spec.mjs`.

| Tab before the restart | `lastAccessed` after the restart |
| --- | --- |
| Activated at least once, then left in the background | **Kept** (to within a few milliseconds) |
| Opened in the background and never activated (e.g. Ctrl/Cmd+click on a link) | **Reset** to the restore time |
| The active tab of a window | Reset to the restore time (it is shown again at restore, so that is fair) |
| Discarded by Memory Saver (`chrome.tabs.discard`) | Kept |

One run, for example:

```text
activated.test        before 09:48:43.578  after 09:48:43.580  (+0.001 s)
never-activated.test  before 09:48:42.951  after 09:48:52.201  (+9.2 s = the restart time)
```

The discarded-tab row comes from the same experiment; the current test does not repeat it.

**Consequence**: with `lastAccessed` alone, a tab opened in the background and never looked at would
never close if Chrome restarts more often than every X days: each restart resets its clock.

## R2. "Last opened" = `lastAccessed` plus the extension's own timestamp per URL

**Decision**: the extension stores its own timestamp per URL in `chrome.storage.local` (key
`t:<url>`) and combines it with `lastAccessed` (`lastOpenedAt` in `extension/core.js`).

**Rationale**: tab IDs change at every restart; URLs do not. A stored time per URL survives the
restart and session restore.

When the timestamp is written (`extension/worker/tracking.js`, called from the tab events that
`extension/background.js` registers):

- A tab becomes active (`tabs.onActivated`): now.
- A URL shows up in a tab (`tabs.onUpdated` with a `url`): now if the tab is active; otherwise
  Chrome's `lastAccessed`, which is the time the tab was opened. If the extension already has a
  timestamp and `lastAccessed` lies in the session-restore window (below), the existing timestamp is
  kept. A later `lastAccessed` replaces an older stored time.
- At every check (`reconcileTracking`): now for the active tab of each window, and `lastAccessed`
  for URLs that have no timestamp yet.
- Tabs restored from the restore list, and tabs the user keeps (**Keep**, unchecked in setup), get
  now.
- A URL's timestamp is removed when no tab shows the URL any more: after a close by Tab Sweeper,
  when a tab closes or leaves the URL (R12), and at every check for URLs that are no longer open.
  The check never removes one in the first 10 minutes after a browser start
  (`PRUNE_GRACE_AFTER_START_MS`), while session restore may still be reopening tabs.

How "last opened" is worked out at check time:

- No `lastAccessed`: the stored time, or now.
- No stored time: `lastAccessed`.
- `lastAccessed` within 2 minutes before or 30 seconds after the browser start
  (`RESTORE_WINDOW_BEFORE_MS`, `RESTORE_WINDOW_AFTER_MS`): it counts as reset by session restore,
  and the stored time is used.
- Otherwise the later of the two.

The approach leans toward keeping tabs (constitution, principle I). When it is unsure, a tab stays
open longer; it never closes early.

**How it was checked**: `tests/restart.spec.mjs` puts the 7-day limit between the time a
never-activated tab was opened and the restart time. Going by Chrome's reset value the tab would
stay open; the extension closes it, because it still has the original opening time. A second test
checks that the startup check closes old tabs that session restore brought back, and keeps a pinned
one.

**Alternatives considered**:

- `lastAccessed` only: fails for background tabs after a restart (R1).
- A timestamp per tab ID: IDs change at every restart, so the data would be lost exactly when it is
  needed.

## R3. Browser start detection without `runtime.onStartup`

**Finding**: `runtime.onStartup` is not sent to extensions loaded with `--load-extension`, which is
how the tests load the extension.

**Decision**: `chrome.storage.session` is empty after every browser start. The first worker run of
a session finds no `sessionStart` there, records the start time (`sessionStart` in session storage,
`startupAt` in local storage) and runs the startup check (`initSession` in
`extension/background.js`). `onStartup` is still registered, so Chrome wakes the worker when the
browser starts. A self-reload for a new release also clears session storage; how the session is
carried over is in specs/002-release-self-update.

**How it was checked**: the missing `onStartup` was seen with the tests' `--load-extension`
launch; nothing more about that experiment was recorded. That the session-storage
detection runs the startup check after a restart is checked in `tests/restart.spec.mjs` (the last
check after the restart has the reason `startup`, and the old restored tabs close).

**Finding**: disabling and enabling the extension again, or reloading it on `chrome://extensions`,
also empties `chrome.storage.session`, so each counts as a browser start: the next worker records
a new `sessionStart` and `startupAt` and runs the startup check. Only a self-reload for a release
carries the session over (002). Checked on 2026-12-19 in Chromium 159.0.8154.6 (Playwright 1.65.1,
headless), from `chrome://extensions` with `chrome.management.setEnabled` off and on, and with
`chrome.developerPrivate.reload`: after each, `lastCheck.reason` was `startup`.

**Alternative considered**: relying on `onStartup` alone. Rejected: the tests could not cover it,
and a missed event would skip the startup check.

## R4. A worker without memory, with serialized storage updates

**Decision**: the service worker keeps nothing in memory that it must not lose, because Chrome stops
an MV3 worker after about 30 seconds of idle time. All data lives in `chrome.storage`. Memory holds
only what a new worker can do without, such as the promise chain below. Read-modify-write steps run
one after the other through that chain (`serialized`), so two events never interleave their
updates.

## R5. Restore entries are written before closing

**Decision**: `closeTabs` writes the restore entries of the whole batch first, then closes the tabs.
A tab that cannot be closed loses its entry again; tabs that closed keep theirs.

**Finding**: `chrome.tabs.remove` with several IDs closes the tabs one by one and stops at the first
one it cannot close (for example one the user closed in the meantime); the tabs before it are
already gone. Before the fix, those tabs lost their restore entries. Now, if the call fails, each
remaining tab is checked and closed on its own; a tab that is gone counts as closed. Checked by the
test "a tab closed during a check does not cost the tabs before it their restore entries" in
`tests/closing.spec.mjs`.

**Details**: the list holds the newest 200 entries (`MAX_CLOSED_ENTRIES`). A batch of more than 200
tabs is kept whole: `addClosedEntries` keeps at least the entries it adds, and the next addition
trims the list to 200 again (T068). Before, the tabs past the 200th of such a batch closed without
an entry. Decided by the maintainer on 2026-12-19, over closing at most 200 tabs per close, which would
close fewer tabs than asked. Limit: the list then has no fixed size, and `chrome.storage.local`
holds 10 MB without `unlimitedStorage`. A batch that does not fit (well over a thousand tabs with
large icon URLs) fails before any tab closes, since the entries are written first: nothing is lost,
but nothing closes either. Each entry has a
`batch` ID per check, so the popup can keep one check's tabs together with **Restore all**. Icon
URLs longer than 8192 characters are not stored. Restore opens the tab in the background of the
last focused normal window.

## R6. The first-run setup turns on only by a click

**Finding**: the first version of the setup page used a submit button, so pressing Enter in the
days field turned the extension on and closed tabs. The tests caught this.

**Decision**: the primary button is a plain button outside the form, and only a click turns the
extension on (setup) or saves (settings). The form has no submit button and two number fields, so
Enter never submits it (HTML implicit submission needs a submit button or a single field); checked in
Chromium 159.0.8154.6: Enter in the days, tab-count and sites fields fired no `submit` event and
saved nothing in settings mode. The submit handler only prevents a page reload. `completeSetup` applies the fixed rules again (no
pinned or active tabs, not the page's own tab) whatever the page sent.

## R7. Large-batch guard

**Decision**:

- An automatic check (`alarm`, `startup`) that would close more than `confirmAbove` tabs (default
  10) closes nothing and stores `held: { count, since }` in `chrome.storage.local`.
- While `held` is set, automatic checks keep holding, even when fewer tabs than the limit are left
  (the user kept or switched to some). Otherwise keeping a few would release the rest without an OK.
- The hold ends with **Close now** (a manual check never asks), when no tab is due any more (Keep
  all, or switching to the tabs), or when the guard is turned off. The count is updated when the
  popup opens and after Keep (`syncHeld`).

**Alternative considered**: releasing the hold once the count drops to the limit. Rejected for the
reason above.

## R8. Kept sites match whole domain labels

**Decision**: a host matches a kept site when it equals the domain or ends in `.` plus the domain
(`matchesDomainList`). Input is reduced to a domain (`normalizeDomain`): lower case, without scheme,
credentials, path, port, leading `*.`, dots or `www.`; `#` lines are comments.

**Alternative considered**: matching by substring or suffix without the dot. Rejected:
`notcorp.test` and `corp.test.evil.test` would count as `corp.test`.

## R9. Storage split and display safety

- Settings live in `chrome.storage.sync`, so they (the kept sites included) follow the Google
  account when Chrome Sync is on. The restore list, timestamps, hold and badge count stay in
  `chrome.storage.local`: they describe this computer's tabs.
- Tab titles and URLs go only into `textContent` or attributes (`el()` in
  `extension/ui-common.js`), never into `innerHTML` (constitution, principle III).
- Favicons load with `referrerpolicy="no-referrer"`. Only `http(s):` and `data:image/` icons load;
  others, and icons that fail, show the site's first letter. Extension pages show Tab Sweeper's own
  icon.
- The badge counts only tabs closed by automatic checks: Close now, setup and agents were asked by
  the user.
- Incognito windows are kept out with `"incognito": "not_allowed"` in the manifest (bug
  `incognito-tabs-stored`). Without the key Chrome uses `spanning`: once the person allows the
  extension in incognito, it sees incognito tabs like any other, and their addresses went into the
  timestamps and the restore list on disk, and to agents. Checked in Chromium 159.0.8154.6: with
  `not_allowed`, allowing incognito access through `chrome.developerPrivate` (what the switch in
  `chrome://extensions` calls) has no effect and `chrome.extension.isAllowedIncognitoAccess()`
  stays false; `chrome.windows.create({ incognito: true })` still opens a window but returns no
  window object, and its tabs never show up in `chrome.tabs.query()`. Rejected: skipping
  `tab.incognito` in every query and event (many paths to keep right), and `split` mode (a second
  instance would still share `chrome.storage.local`, which is on disk).

## R10. How the feature is tested

- Playwright's bundled Chromium in the new headless mode (`channel: 'chromium'`), a fresh profile
  per test, the unpacked extension loaded with `--load-extension`. No window opens, so the tests
  never take focus.
- `--host-resolver-rules` maps every host name to a local test server (`tests/fixtures.mjs`), so
  tests use names like `http://old.test/` without network access. `.test` hosts avoid
  HSTS-preloaded domains that Chrome would upgrade to https.
- Old tabs are simulated with a test-only clock offset: the key `testTimeOffsetMs` in
  `chrome.storage.local` makes the extension evaluate tab ages as if "now" were that many
  milliseconds later (`loadContext`). The UI never sets it.
- A test that puts the limit between two tabs only seconds apart stops the clock instead: the key
  `testNowMs` fixes "now" (`ext.setClock()`), so the time the test itself takes cannot move a tab
  past the limit. With a moving clock, the setup test failed on a busy machine: its last check came
  more than the 1.5-second margin later and closed a tab it expected to stay open (bug
  `setup-test-clock-race`).
- `--mute-audio` is dropped so a tab can become audible; the audio test mutes its tab through the
  tabs API instead.

## R12. A closed or left URL forgets its timestamp at once

**Finding**: before this change, a timestamp stayed until the next check (up to 30 minutes, and
never in the first 10 minutes after a start) when the user closed a tab or the tab moved to another
URL. If Chrome quit in between, the old timestamp survived. A new background tab on that URL within
30 seconds of the next start then counted as restored (R2) and took the old time over, so it could
close at once. `tests/restart.spec.mjs` ("a URL closed or left before a quit ...") reproduced this
with a real restart in Chromium 159.0.8154.6, and passes since the change.

**Decision**: the worker keeps the URL each tab shows in `chrome.storage.session` (`u:<tabId>`,
written on `tabs.onUpdated` and rebuilt at every check). When a tab closes (`tabs.onRemoved`) or
shows a new URL, `forgetIfGone()` in `extension/worker/tracking.js` removes the old URL's timestamp if no
tab shows it any more, as `closeTabs()` already did for Tab Sweeper's own closes. A tab that closes
with its window (`isWindowClosing`) keeps it: quitting Chrome looks the same, and session restore
brings those tabs back with their times (R1, R2).

**Alternatives considered**:

- Removing every timestamp of a URL that is not open whenever any tab closes: could hit tabs that
  session restore has not created yet.
- Treating every background tab in the restore window as new: breaks R2 for tabs that were never
  activated, which would then never close if Chrome restarts often.
- Forgetting on window close too: at a quit, windows close one after another, so the tabs of every
  window but the last would lose their times.

## R13. The service worker is split into classic scripts

**Decision**: `background.js` only loads the worker's scripts with `importScripts`, registers every
event that wakes the worker, and runs the start-up work. The work itself sits in one script per
concern in `extension/worker/`, each owned by one feature: `tracking.js`, `checks.js` and
`closing.js` (this feature), `release.js` (002), `bridge.js`, `agent-requests.js` and
`agent-view.js` (003). All are classic scripts in one global scope, like `core.js`.

**Rationale**: one 840-line file held three features; a reader looking for how agents see a title,
or how a release is picked up, now opens one short file. Registering every listener in
`background.js` keeps one place that shows what wakes the worker; MV3 needs the listeners
registered synchronously at the top level, which `importScripts` (synchronous) allows.

**Alternatives considered**: an ES module worker (`"type": "module"`) with imports and exports.
Module scope is not global, so the tests could no longer call worker functions or set worker
state through `ext.eval` (`runCheck`, `closeTabs`, `lastReleaseCheck = 0`, `bridgeTask = …`)
without test hooks in the shipped code; the pages would need modules too, to share `core.js`.

Moving the popup and the settings page into `extension/pages/`: it changes the manifest, the page
URLs, the tests and the specs for little gain. With the worker scripts in `worker/`, the root holds
only the entry files, the two pages and the scripts and styles they share.

## R11. Limits

- Tested in headless Chromium only, so the tests never take window focus. Session restore is the
  same browser code in headed Chrome, but that was not run.
- Tabs with the same URL share one timestamp, so the most recent one counts for all of them. This
  keeps a duplicate open longer, with one exception: a new background tab opened within about 30
  seconds after a browser start, on a URL that a restored tab shows, takes over the restored tab's
  old time and can close early. Nothing tells it from a restored tab (R12).
- A tab opened in the background within about 30 seconds after a browser start can still take
  over an older timestamp when its URL's last tab closed with its window: a window closed as a whole
  with Chrome quit before the next check, or any quit while "Continue where you left off" is off,
  because then no tab comes back and every timestamp stays (R12).
- The settings are one `chrome.storage.sync` item (FR-043), and Chrome limits one item to 8,192
  bytes (`QUOTA_BYTES_PER_ITEM`), counted as the key plus the JSON value. The kept sites are the
  only part that grows, so the limit falls at about 250 to 450 domains, depending on their length.
  Checked on 2026-12-19 in Chromium 159.0.8154.6 (Playwright 1.65.1, headless): 250 sites of 28
  characters saved, 260 (8,202 bytes) failed with `Resource::kQuotaBytesPerItem quota exceeded`.
  The pages show no error for it yet (`.specify/bugs/settings-sync-quota-silent`).
- A check, the setup's Close and an agent's `close` read the tabs with one `chrome.tabs.query`,
  then write the restore entries and close (R5). A tab the user switches to in those few
  milliseconds can close while it is active. It has its restore entry by then, and Chrome has no
  call that closes a tab only if it is not active, so the gap cannot be closed from the extension.
