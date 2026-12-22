# Research: Release Copy and Self-Update

Decisions and the Chrome findings behind them, for versions 1.1 (fixed ID, release folder), 1.2
(self-reload) and 1.3 (source-folder guard). Each finding says how it was checked. Chromium
versions are the ones recorded at the time.

## R1. Fixed extension ID through the manifest `key` (1.1)

- **Finding**: An unpacked extension without a `key` gets an ID computed from its folder path.
  Chrome keeps `chrome.storage` data under the ID, so moving the folder meant a new, empty
  extension.
- **Decision**: `manifest.json` carries a public key, which fixes the ID to
  `cbkiiddmghjkeknlaefiealdogfhkcbh` whatever folder Chrome loads. The private key was not kept.
- **Rationale**: Settings, the restore list and the timestamps survive a move of the project or a
  switch between folders. The same fixed ID lets the native messaging host manifest name the
  extension for everyone who clones the repository (see `specs/003-agent-bridge/`).
- **Alternatives considered**: No `key`, so the ID follows the path: a move loses all data.
  Keeping the private key: loading unpacked does not need it, and the Chrome Web Store would
  assign its own ID anyway.
- **Consequence**: `extension/` and `release/extension/` are the same extension. Loading both at
  the same time is not supported.
- **Checked by**: `tests/closing.spec.mjs`, "the manifest key fixes the extension ID" (the test
  loads the extension from its own folder and expects that ID).

## R2. A separate folder for Chrome, written only by the release script (1.1)

- **Finding**: Chrome reads the popup and the settings page from disk every time they open. The
  service worker keeps running the code it loaded until the extension is reloaded.
- **Decision**: Chrome loads `release/extension/`, and code is edited in `extension/`. Only
  `scripts/release.mjs` writes the release folder. `yarn release` runs `eslint .` and
  `playwright test`, then the script copies one folder to the other. Run on its own
  (`node scripts/release.mjs`), the script copies without these checks. It takes the source and
  target folders as arguments, so the tests release temporary copies with it.
- **Rationale**: Work in progress never reaches the extension in daily use until it is released
  on purpose (Principle V).
- **Alternatives considered**: Loading `extension/` directly: every saved edit would show up in the
  popup and settings page, next to a worker that still runs the old code.
- **Detail**: The script replaces files one by one instead of deleting the folder, so Chrome never
  finds it missing. It writes a file only when its bytes differ, removes files the source no longer
  has, and skips names that start with a dot.

## R3. Release versions: `<source version>.<release number>` (1.2)

- **Decision**: The source manifest has a three-part version (`1.3.0`); the script refuses anything
  else. Each release that changes a file, removes one, or changes the manifest gets the next
  release number as a fourth part (`1.3.0.1`, `1.3.0.2`, ...). A new source version starts again at
  1. A release without changes keeps its version and prints "nothing changed".
- **Rationale**: A different version on disk tells the running worker that a new release waits,
  and the version shows which release runs.
- **Alternatives considered**: Keeping the source version in the copy: the worker could not tell a
  new release from the one it runs while the source version stays the same.
- **Detail**: Chrome allows at most 65535 in each version part, so release number 65535 is
  followed by 1. `manifest.json` is written last: a new version on disk means every other file is
  already in place.
- **Checked by**: `tests/release.spec.mjs`, "the release script numbers releases and skips
  unchanged ones".

## R4. Detecting a new release on disk (1.2)

- **Finding**: Chrome serves the popup, the settings page and every other file from disk, but runs
  the service worker it loaded at the last (re)load. Checked in Chromium 158: `fetch()` of the
  extension's own `manifest.json` returns the file on disk, while `chrome.runtime.getManifest()`
  returns the loaded one.
- **Decision**: `checkForRelease()` in `worker/release.js` fetches `manifest.json` with
  `cache: 'no-store'` and compares its version with the loaded one. A different version means a
  complete new release is waiting, because the release writes the manifest last. If the fetch or
  the JSON fails (for example while a release writes the file), the result is "current" and the
  next check tries again.
- **Alternatives considered**: Asking the user to click the reload button in
  `chrome://extensions` after each release, which is how 1.1 worked.

## R5. When the extension checks (1.2)

- **Decision**: When the worker starts, after every alarm (every 30 minutes), and on a tab switch
  at most once a minute (`RELEASE_CHECK_INTERVAL_MS`). Checks run in the worker's serialized
  queue, one after the other with the other storage work.
- **Rationale**: Workers wake up often while someone uses the browser, so a release usually
  arrives within a minute. The time of the last check lives only in memory; losing it with the
  worker only means one extra check.

## R6. Waiting while an extension page is open (1.2)

- **Finding**: A reload closes every open extension page. Checked: an open settings tab was
  closed.
- **Decision**: Before reloading, `chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] })`
  lists open extension pages. If there is one, the result is "waiting" and a later check tries
  again. The settings page opens in a tab (`options_ui.open_in_tab`), so `TAB` covers it.
- **Checked by**: `tests/release.spec.mjs`, "a new release reloads the extension by itself, but not
  while one of its pages is open", and "a page opened while a self-reload waits for the bridge stays
  open": the check looks for open pages again right before the reload (T030).

## R7. Keeping the browser session across a self-reload (1.2)

- **Finding**: A reload keeps `chrome.storage.local` but clears `chrome.storage.session`. The first
  worker run with an empty `chrome.storage.session` counts as a new browser session and runs the
  startup check.
- **Decision**: Right before `chrome.runtime.reload()`, the worker stores
  `selfReload: { at, sessionStart, from, to }` in `chrome.storage.local`. The next worker removes
  the note and takes the session over (restores `sessionStart`, no startup check, `startupAt`
  unchanged) if the note is less than 30 seconds old (`SELF_RELOAD_MAX_MS`). A self-reload takes
  well under a second; an older note comes from a reload that never finished, so that start counts
  as a new session.
- **Rationale**: A reload is not a browser start. Treating it as one would run an extra check and
  move `startupAt`, which the tracking uses to recognize tabs reset by session restore (see
  `specs/001-tab-auto-close/`).
- **Checked by**: `tests/release.spec.mjs`: after the reload, `sessionStart`, `setupDone`,
  `lastCheck` and `startupAt` are unchanged, the note is gone, and the open tabs are still there.

## R8. Developer mode is required (1.2)

- **Finding**: An unpacked extension that reloads itself is disabled
  (`DISABLE_UNSUPPORTED_DEVELOPER_EXTENSION`) when Developer mode is off.
- **Decision**: Keep the requirement. Load unpacked needs Developer mode anyway, and the README
  tells users to keep it on. The tests turn it on through `chrome.developerPrivate` on
  `chrome://extensions` (`enableDeveloperMode()` in `tests/fixtures.mjs`).

## R9. Letting a bridge connection attempt finish before a reload (1.3)

- **Finding**: A native port disconnected while Chrome is still starting the host leaves the host
  running until Chrome quits (see `specs/003-agent-bridge/research.md`).
- **Decision**: `checkForRelease()` awaits a running connection attempt (`bridgeTask`) before it
  reloads.
- **Not tested**: whether a reload during a host start would leave an orphan host.
- **Gap** (read from the code, 2026-12-19): the wait covers only an attempt that runs when
  `checkForRelease()` reaches it. An attempt that starts after that (a tab activation, a settings
  change or the settings page asking), while the check stores `selfReload` and looks for open pages
  again, is not waited for, and `chrome.runtime.reload()` can still cut it off. The window is a few
  milliseconds.
- **Checked by**: `tests/release.spec.mjs` runs with the bridge installed in the test profile and a
  minimal `PATH`; after each reload the CLI reaches the new version through the socket. "a page
  opened while a self-reload waits for the bridge stays open" holds a bridge attempt open and sees
  the check wait for it.

## R10. Only release copies reload themselves (1.3)

- **Decision**: `checkForRelease()` returns "source" and never reloads when the loaded version has
  three parts. `isReleaseCopy()` in `core.js` tests for a four-part version: the release script
  gives the copy four parts, and the source folder always has three (the script refuses anything
  else).
- **Why (the 1.3 incident)**: During the work on 1.3, a Chrome in daily use had loaded
  `extension/` itself. When its version changed to 1.3.0 during development, the 1.2 worker
  reloaded into the unfinished code and kept running it, because the version did not change again
  until the work was done. What was seen: Chrome reported version 1.3.0 loaded from `extension/`,
  with the new permission (a test connection from the console started the host). But the worker
  never wrote a bridge status in two days, so the settings page showed "Connecting…". The code the
  worker ran was not inspected.
- **Checked by**: `tests/release.spec.mjs`, "a copy loaded from the source folder never reloads
  itself, and the setup and settings say so". Without the guard this test fails, because the
  extension reloads into the changed code. A tab switch does not reload it either.

## R11. The source-folder warning and the way back (1.3)

- **Decision**: One text, `SOURCE_COPY_WARNING` in `worker/agent-requests.js`. The setup and settings pages show it
  as a card (`#sourceWarning`), also on the setup page because loading the wrong folder happens
  when installing. Agents get it as `warning` in `status` and `list` (the bridge only passes it on;
  see `specs/003-agent-bridge/`).
- **Finding**: Load unpacked on `release/extension` replaces the card in place, with the same ID
  and all data kept. Checked in Chromium 158 with the DevTools command `Extensions.loadUnpacked`,
  which uses the same installer as the button, and in that everyday Chrome: setup, settings and the
  restore list came through.
- **Decision**: The settings page shows the version that runs (`Tab Sweeper 1.3.0.2`), so a person
  can see whether a release arrived and whether the copy is a release copy.

## R12. Permission changes through a self-reload (1.3)

- **Finding**: Adding the `nativeMessaging` permission in a self-reload (1.2 → 1.3) kept the
  extension enabled and granted the permission. Tested with an extension loaded by
  `--load-extension` and Developer mode on, not through "Load unpacked"; both are unpacked
  extensions, but the second was not run.

## R13. Open questions (not tested)

- Chrome quitting between a release and the reload. At its next start Chrome reads the new
  manifest, so the versions match and no reload follows. Chrome should register the worker again
  because the version changed. If it ever kept the old worker, the next release fixes it, or the
  reload icon in `chrome://extensions`.
- A reload while Chrome is still starting the bridge host (R9).
- A permission change through "Load unpacked" instead of `--load-extension` (R12).
