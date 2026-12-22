# Data Model: Agent Bridge

The bridge adds one setting, one state record and the messages between the CLI, the host and the
extension. Tabs, restore entries and the "last opened" data belong to 001; this file shows only how
agents see them.

## Setting: agentAccess

Stored in `chrome.storage.sync` under `settings`, with the other settings.

| Field | Type | Rule |
|-------|------|------|
| `agentAccess` | boolean | Default `true`. `normalizeSettings()` reads anything but `false` as `true`. |

A change to `settings` makes the worker connect or disconnect (`connectBridge()`). Every agent
request reads the setting again (`agentSettings()`) and fails with "Agent access is off in the Tab
Sweeper settings." while it is off.

## Bridge state

Stored in `chrome.storage.session` under `bridge`, written by the worker, read by the settings page.
It is empty after every browser start; the page then shows "Connecting…".

| Field | Type | Meaning |
|-------|------|---------|
| `state` | `off` \| `connecting` \| `connected` \| `not-installed` \| `error` | See transitions below |
| `detail` | string | `connected`: the socket path. `error`: the host's `hostError` text, or Chrome's disconnect message. Otherwise empty or Chrome's message. |
| `at` | number | Time of the change, ms since the epoch |

State transitions (`updateBridge()`, `onBridgeMessage()`):

```text
           setting off                      setting on, no port
  any ───────────────────▶ off      any ─────────────────────────▶ connecting
  connecting ── hello ───────────────────────────────────────────▶ connected
  connecting ── connectNative throws ────────────────────────────▶ error
  connecting/connected ── disconnect, message contains "not found" ▶ not-installed
  connecting/connected ── other disconnect ──────────────────────▶ error (detail: hostError or message)
```

A disconnect made on purpose (setting off, or a replaced port) does not change the state.

Worker memory (lost when the worker stops; a new worker connects again): `bridgePort`,
`bridgeHostError`, `lastBridgeAttempt`, `bridgeTask` (the running attempt) and `bridgeAgain` (run
the attempt once more).

## Host registration

The host manifest `tab_sweeper.bridge.json`, in the browser's `NativeMessagingHosts` folder:

| Field | Value |
|-------|-------|
| `name` | `tab_sweeper.bridge` |
| `description` | `Tab Sweeper bridge for AI agents` |
| `path` | absolute path of the launcher |
| `type` | `stdio` |
| `allowed_origins` | `["chrome-extension://<extension ID>/"]`, the ID computed from the manifest `key` |

The launcher (`agent/launcher.sh` by default, mode `0755`) is a `/bin/sh` script that runs
`exec '<node>' '<repo>/agent/host.mjs' "$@"`. With `--socket`, it first exports
`TAB_SWEEPER_SOCKET`.

## Socket

`~/.tab-sweeper/bridge.sock` by default, or `TAB_SWEEPER_SOCKET`. Folder mode `0700` (default folder
only), socket mode `0600`. The file outlives the host that created it; the next host checks it
(research R8).

## Messages

Socket requests and answers are described in `contracts/socket-protocol.md`, the native messages in
`contracts/native-messaging.md`. Their parts:

| Entity | Fields |
|--------|--------|
| Agent request | `id` (client's, any JSON value, default `null`), `type` (`status`, `list`, `close`, `keep`, `closed`, `restore`), and per type: `dueOnly`, `fullUrls`, `tabIds` (integers), `search`, `limit` (1 to 200, default 50: a larger number counts as 200, one below 1 as 1; a missing value, 0 or anything but a number means 50), `restoreIds` (strings) |
| Agent answer | `id` (the client's), `ok` (boolean), then `result` (object) or `error` (string) |
| Relayed request | `id` (the host's own, a counter), `request` (the agent request without its `id`) |
| Host control | `{ type: "hello", socket, pid }` after binding; `{ type: "hostError", error }` before exiting with 1 |

## Agent views

### Tab (in `list`)

| Field | Type | Notes |
|-------|------|-------|
| `id` | integer | Chrome's tab ID; changes when Chrome restarts |
| `window` | integer | Chrome's window ID |
| `title` | string | Cut at 300 characters. A tab without a title, or whose title is its address, shows its address under the same rules as `url` ; a title that starts like an address loses its query and fragment, and any title loses everything from a `?key=` or `#key=` word on (R15) |
| `url` | string | `agentUrl()`; full only with `fullUrls`. Cut at 500 characters, full or not |
| `status` | `due` \| `later` \| `kept` | From 001's evaluation |
| `lastOpened` | ISO 8601 string | 001's "last opened" |
| `unusedFor` | string | `formatDuration()`, for example `8 days` |
| `closesIn` | string | Only for `later` |
| `keptBecause` | `Pinned` \| `Active tab` \| `Playing audio` \| `In a group` \| `Kept site` | Only for `kept` |

### Restore entry (in `closed`)

Stored by 001's `closeTabs()` in `chrome.storage.local` under `closed`, with the full address and
`reason: "agent"` for agent closes. Agents see:

| Field | Source |
|-------|--------|
| `restoreId` | entry `id` (a UUID) |
| `title` | entry `title`, cut at 300 characters. An entry without a title, or whose title is its address, shows its address under the same rules as `url` ; a title that starts like an address loses its query and fragment, and any title loses everything from a `?key=` or `#key=` word on (R15) |
| `url` | `agentUrl(entry.url, fullUrls)`, cut at 500 characters, full or not |
| `closedAt` | entry `closedAt` as ISO 8601 |
| `closedBy` | entry `reason`: `alarm`, `startup`, `manual`, `setup` or `agent` |

The popup shows `reason: "agent"` as "Closed by an agent". As for `manual` and `setup`,
`closeTabs()` does not add agent closes to the badge count `unseenClosed`.
