# Implementation Plan: Release Copy and Self-Update

**Branch**: `002-release-self-update` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written after delivery. The design below is what versions 1.1 (fixed ID, release folder),
1.2 (self-reload) and 1.3 (source-folder guard) built. The code is the reference; this plan
records it in Spec Kit form.

## Summary

Chrome loads `release/extension/`, a copy that only `scripts/release.mjs` writes; `yarn release`
runs the linter and the tests before it. The script copies the source file by file, gives every
changed release a four-part version and writes `manifest.json` last. The service worker compares the
version on disk (`fetch()` of its own `manifest.json`) with the loaded one
(`chrome.runtime.getManifest()`) and calls `chrome.runtime.reload()` when they differ and no
extension page is open. A `selfReload` note in `chrome.storage.local` lets the next worker continue
the browser session. A copy with a three-part version is the source folder: it never reloads itself
and shows a warning. The `key` in `manifest.json` fixes the extension ID, so all of this keeps the
same data.

## Technical Context

**Language/Version**: JavaScript (ES2022). Extension code runs as is in Chrome; the release script
runs on Node.js 20.19 or later (ES modules).

**Primary Dependencies**: None at runtime. Chrome extension APIs: `runtime.getManifest`,
`runtime.getURL` with `fetch`, `runtime.getContexts`, `runtime.reload`, `storage.local`,
`storage.session`, `alarms`, `tabs.onActivated`. Node.js built-ins `fs` and `path` in the script.
Development only: ESLint and Playwright.

**Storage**: The release folder on disk. `chrome.storage.local` key `selfReload` (the reload
note); `chrome.storage.session` key `sessionStart`. See [data-model.md](./data-model.md).

**Testing**: Playwright with its bundled Chromium, headless, a fresh profile per test:
`tests/release.spec.mjs`, the fixed-ID test in `tests/closing.spec.mjs`, and the agents' warning
field in `tests/agent.spec.mjs`.

**Target Platform**: Chrome 121 or later (Manifest V3), loaded unpacked with Developer mode on.
Chromium, Brave and Edge load it the same way.

**Project Type**: Browser extension without a build step, plus a Node.js release script.

**Performance Goals**: A new release runs without any click in the browser, as soon as no Tab
Sweeper page is open: at the first tab switch that comes at least a minute after the previous
check, and at the latest at the next periodic check (at most 30 minutes later) (spec SC-002). A
self-reload takes well under a second.

**Constraints**: No build step and no new permission. A reload must never close an open
extension page. The release folder must never be missing while Chrome runs it.

**Scale/Scope**: 23 files in `extension/` (4 of them icons, 7 in `worker/`). Up to 65535 releases per source
version (Chrome's limit for one version part).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How this feature complies | Result |
| --- | --- | --- |
| I. Keep the Tab When Unsure | A self-reload carries the session start over, so it never looks like a browser start: no extra startup check, and `startupAt` stays at the real browser start. Otherwise tabs used around the reload would fall under the session-restore rule, which takes the stored timestamp instead of the later of it and `lastAccessed`. The restore list and timestamps stay in `chrome.storage.local`. | Pass |
| II. Plain Extension, Minimal Permissions | The release copies files byte for byte; only the manifest version changes. Reloading, `getContexts` and fetching the extension's own manifest need no permission. | Pass |
| III. Private by Design | The release check fetches only the extension's own `manifest.json`. The warning to agents is a fixed text. | Pass |
| IV. Every Behavior Change Has a Headless Test | `tests/release.spec.mjs` covers numbering, self-reload, waiting for open pages, session and data kept, tab-switch pickup and the source-folder guard; `tests/closing.spec.mjs` covers the fixed ID. The Chrome findings are recorded with their checks in [research.md](./research.md). The requirements without an automated test are listed in Complexity Tracking. | Pass, with the recorded exceptions |
| V. The Everyday Extension Changes Only Through a Release | This feature implements the principle: separate folders, only `scripts/release.mjs` writes the release folder, `yarn release` runs lint and tests before it, only four-part versions reload, the source folder warns, and the `key` fixes the ID. | Pass |

Post-design re-check: Pass. The untested requirements are recorded in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/002-release-self-update/
├── plan.md              # This file
├── research.md          # Decisions and Chrome findings
├── data-model.md        # Versions, release folder, reload note, warning
├── quickstart.md        # How to validate the feature
├── contracts/
│   ├── release-command.md       # yarn release / scripts/release.mjs
│   └── release-check.md         # checkForRelease() results and the agents' warning field
├── checklists/
│   └── requirements.md  # Spec quality checklist
└── tasks.md             # Task list (all done)
```

### Source Code (repository root)

```text
extension/
├── manifest.json        # "key" (fixed ID), three-part source "version"
├── core.js              # isReleaseCopy()
├── background.js        # initSession() reads selfReload; the release check on worker start,
│                        # alarm and tab switch
├── worker/
│   ├── release.js       # checkForRelease(); waits for bridgeTask before reloading
│   └── agent-requests.js  # SOURCE_COPY_WARNING in the agents' status and list answers (the
│                          # handlers themselves belong to specs/003-agent-bridge)
├── options.html         # #sourceWarning card, #versionText
├── options.js           # shows the warning on setup and settings, the version on settings
└── options.css          # .source-warning, .version styles

scripts/
└── release.mjs          # copies extension/ to release/extension/ with a release version

release/extension/       # the copy Chrome loads (ignored by git)

tests/
├── release.spec.mjs     # numbering, self-reload, source-folder guard
├── closing.spec.mjs     # the manifest key fixes the extension ID
├── agent.spec.mjs       # the warning field in status and list (the rest is specs/003)
└── fixtures.mjs         # launch() with extPath, enableDeveloperMode()

package.json             # "release": "yarn lint && yarn test && node scripts/release.mjs"
.gitignore               # release/
```

**Structure Decision**: Single project. The extension stays one flat folder that Chrome loads as
it is (Principle II); the release script lives in `scripts/` next to the other Node tools.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| Principle IV: the requirements and edge cases below have no automated test. | Delivered before the constitution was ratified. A test comes with the next change to that behavior. | Writing all the tests now is a separate piece of work; this folder records the feature as delivered. |

Requirements and edge cases without an automated test:

- FR-002 and US1 scenario 5: `yarn release` copies nothing when the linter or a test fails.
- FR-003: names that start with a dot are not copied.
- FR-004: files are replaced one at a time, and the manifest is written last.
- FR-007 and US1 scenario 6: a source version that is not three numbers is refused.
- FR-008: the file counts and the pickup line of the report (the version in it is tested).
- FR-010: the checks at worker start and after the periodic check (the tab switch is tested).
- FR-011: the wait while the popup is open (the wait for the settings page is tested).
- FR-012 and the edge case "A self-reload does not finish": a reload note older than 30 seconds,
  and that a self-reload keeps the settings and the restore list (the setup state, the last check
  and the session start are tested).
- US2 scenario 2: loading the release folder over a source-folder copy keeps the data (checked by
  experiment, research R11).
- Edge cases: a check while a release is written, the browser quitting before the reload, the
  release number after 65535, and Developer mode off.
