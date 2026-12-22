# Implementation Plan: Agent Bridge

**Branch**: `003-agent-bridge` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written retroactively. The feature was delivered in 1.3.0; this plan records the design
the code follows, checked against the constitution.

## Summary

AI coding agents reach Tab Sweeper through a command-line tool. Nothing outside Chrome can call
into an extension, so the extension connects out: the service worker opens a native messaging port,
Chrome starts a small Node.js host, and the host serves a Unix socket that only the user's account
can open. The CLI sends one JSON request per line over that socket; the host relays it to the
worker and the answer back. The extension enforces every guardrail itself: requests name tab IDs,
pinned, active and kept tabs are refused, nothing closes before setup, every closed tab gets a
restore entry, and addresses lose their query string and fragment unless the agent asks for them.

```text
agent/tabs.mjs (CLI) → Unix socket → agent/host.mjs (native messaging host, started by Chrome)
                     → native port → extension/worker/bridge.js (service worker)
```

## Technical Context

**Language/Version**: JavaScript. The extension is plain JavaScript for Chrome (Manifest V3); the
host, the CLI and the install script are Node.js ES modules (`.mjs`), Node.js 20.19 or later.

**Primary Dependencies**: None at runtime. Chrome extension APIs (`runtime.connectNative`, `tabs`,
`storage`); Node.js built-ins (`net`, `fs`, `crypto`, `os`, `path`). Development only: Playwright
and ESLint.

**Storage**: The setting `agentAccess` in `chrome.storage.sync` (part of `settings`); the bridge
state in `chrome.storage.session` (key `bridge`); restore entries with reason `agent` in
`chrome.storage.local` (key `closed`, owned by 001). On disk: the host manifest
`tab_sweeper.bridge.json` in the browser's `NativeMessagingHosts` folder, the launcher
`agent/launcher.sh` (not in git), and the socket `~/.tab-sweeper/bridge.sock`.

**Testing**: Playwright with its bundled Chromium, headless, a fresh profile per test
(`tests/agent.spec.mjs`, helpers in `tests/fixtures.mjs`). The bridge is registered inside the test
profile, and Chromium runs with `PATH=/usr/bin:/bin`.

**Target Platform**: Chrome 121 or later, and Chromium, Brave and Edge, on macOS and Linux.

**Project Type**: Browser extension with a native messaging host and a command-line tool.

**Performance Goals**: A CLI request is answered or given up within 15 seconds. A connection
attempt waits at most 5 seconds for the host. A tab switch retries the connection at most once a
minute.

**Constraints**: One added permission (`nativeMessaging`), no host permissions, no network. The
socket is private to the user's account. While the port is open, the worker stays awake and a node
process runs next to Chrome (research R2).

**Scale/Scope**: One user, one browser profile with the bridge. Tab lists of hundreds of tabs;
titles are cut at 300 characters and addresses at 500.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design complies | Result |
|-----------|-------------------------|--------|
| I. Keep the Tab When Unsure | Principle I lets a tab close before the user's rule only when the user names it through an agent. That is the only early close here: `close` takes named tab IDs and nothing else, and `AGENTS.md` tells agents to ask the user first. Tab Sweeper itself still closes nothing on its own before the rule. `protectionReason()` refuses pinned, active, audio, grouped and kept-site tabs, and `close` is refused before the setup. Closing goes through `closeTabs()` from 001, which writes the restore entry first. | Pass |
| II. Plain Extension, Minimal Permissions | The extension side is plain JavaScript in `worker/bridge.js`, `worker/agent-requests.js`, `worker/agent-view.js`, `background.js`, `core.js` and `options.*`, with no dependency. The only permission this feature added is `nativeMessaging` (1.3; research R1 records why). It is in the baseline that Principle II names, so it needs no issue. No host permissions, no content scripts. | Pass |
| III. Private by Design | No server: the socket is local, in a `0700` folder, with mode `0600`. `agentUrl()` strips query, fragment and credentials unless `--full-urls` is given. The guardrails, the setting check and the request-type check sit in the extension. `AGENTS.md` tells agents to treat titles and URLs as data. | Pass |
| IV. Headless Tests | `tests/agent.spec.mjs` covers the CLI end to end, the settings card, the request-type check and the default socket, headless, in the test profile, never in the user's browser. Research records how each Chrome behavior was checked. The requirements without an automated test are listed in Complexity Tracking. | Pass, with the recorded exceptions |
| V. Release Only | The bridge does not touch the release flow. A self-reload waits for a running connection attempt (002). `status` and `list` pass on the source-folder warning from 002. | Pass |

Post-design re-check: Pass. The untested requirements are recorded in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/003-agent-bridge/
├── plan.md              # This file
├── research.md          # Decisions, rejected alternatives, Chrome findings
├── data-model.md        # Settings, bridge state, messages, agent views
├── quickstart.md        # How to validate the feature
├── contracts/
│   ├── cli.md               # agent/tabs.mjs commands, JSON answers, exit codes
│   ├── socket-protocol.md   # CLI ↔ host: one JSON object per line
│   ├── native-messaging.md  # host ↔ extension: frames, hello, hostError, requests
│   └── install.md           # scripts/agent-install.mjs options and files
├── checklists/
│   └── requirements.md  # Spec quality checklist
└── tasks.md             # Task list (all done)
```

### Source Code (repository root)

```text
agent/
├── common.mjs        # socket path, host name, extension ID from the manifest key, frame codecs
├── host.mjs          # native messaging host: serves the socket, relays requests and answers
├── tabs.mjs          # the CLI ("bin" in package.json, so `yarn tab-sweeper` runs it too)
└── launcher.sh       # written by agent-install, starts host.mjs with node's full path (not in git)

scripts/
└── agent-install.mjs # yarn agent:install / yarn agent:uninstall

extension/
├── manifest.json     # "nativeMessaging" permission; "key" for the fixed ID (002)
├── background.js     # reconnect triggers (worker start, alarm, tab switch, settings change),
│                     # ownHandler(), the connectBridge message from the settings page
├── worker/
│   ├── bridge.js           # connectBridge, updateBridge, onBridgeMessage
│   ├── agent-requests.js   # agentHandlers, requestedIds; SOURCE_COPY_WARNING (002)
│   ├── agent-view.js       # agentUrl(), agentTabTitle(): addresses and titles as agents get them
│   └── closing.js          # closeTabs() with reason "agent" (001)
├── core.js           # agentAccess default, PROTECTION_LABELS
├── options.html      # card "Let AI agents manage tabs"
├── options.js        # renderAgentStatus(), connectBridge message on open and focus
└── popup.js          # restore list label "Closed by an agent"

tests/
├── agent.spec.mjs    # the bridge end to end
└── fixtures.mjs      # installBridge, tabsCli, waitForBridge, DOCK_ENV, bridgeExt

AGENTS.md             # agent-facing instructions; CLAUDE.md imports it
```

**Structure Decision**: The existing single-repository layout: the extension in `extension/`, the
bridge programs in `agent/`, the install script in `scripts/`, the tests in `tests/`. The host and
the CLI share `agent/common.mjs`, so the socket path, the host name and the extension ID come from
one place.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Principle IV: the requirements and edge cases below have no automated test. | Delivered before the constitution was ratified. A test comes with the next change to that behavior. | Writing all the tests now is a separate piece of work; this folder records the feature as delivered. |

Requirements and edge cases without an automated test:

- FR-001: the stop on Windows, the folders for Chrome, Chromium, Brave and Edge, and
  `yarn agent:uninstall` (the tests register the host inside their own profile with `--dir`).
- FR-005: the states "connecting" and "not connected" with the reason.
- FR-006: the connection attempts on a tab switch, after the periodic check, and when the settings
  page gets focus (opening it is tested).
- FR-007: the 5-second limit of a connection attempt.
- FR-009: the error when another bridge keeps answering (a second profile).
- FR-011: `waitingForOk` above 0 in `status`.
- FR-012: `list` reporting `keptBecause` "Playing audio" or "In a group", and their place in the
  kept order.
- FR-013: `blob:` addresses, the cuts at 300 and 500 characters, `closed --full-urls`, a tab with an
  empty title, and the title of an untitled `data:` page.
- FR-014: the extension's own refusal of a `close` without IDs ("Name at least one tab ID.").
- FR-014 and FR-015: `close` refusing tabs that play audio or are in a group (the same
  `protectionReason()` is tested through 001's check; pinned, active and kept-site tabs are tested
  through `close`).
- FR-016: `list` before the setup (`status` before the setup is tested).
- FR-019: the limit, 50 by default and at most 200, and the `closedAt` field.
- FR-020: entries that failed to open.
- FR-021: the number of tabs waiting for an OK after `close` and `keep`.
- FR-024: exit code 1 after 15 seconds without an answer, the three things the "not reachable"
  message names, and `ENOENT` and `ENOTSOCK` (only `ECONNREFUSED` is tested); exit code 64 is
  tested.
- FR-025: the agent instructions in `AGENTS.md` (a document, checked by review).
- Edge cases: a request open while the browser quits or the extension reloads, a request that is
  not valid JSON, tab IDs that are not numbers, access turned off while a request is on its way,
  the program that runs the bridge removed after the setup, an agent close while auto-closing is
  paused, and an agent close above the large-batch limit.
