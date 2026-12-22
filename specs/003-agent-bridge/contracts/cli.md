# Contract: `agent/tabs.mjs`

The command-line tool for agents and people. Run it as `node agent/tabs.mjs <command>` from the
repository, or `yarn tab-sweeper <command>`. `AGENTS.md` tells agents how to use it with the user.

```text
node agent/tabs.mjs <command> [options]

status                      the rule, tab counts, and whether tabs wait for an OK
list [--due] [--full-urls]  open tabs: due now, closes later (time left) or always kept (why)
close <tabId>...            close these tabs; pinned, active and kept tabs are refused
keep <tabId>...             restart the countdown of these tabs
closed [words] [--limit N] [--full-urls]
                            the restore list, newest first, filtered by words in title or URL
restore <restoreId>...      reopen closed tabs in the background

--full-urls      include query strings and fragments
--socket <path>  bridge socket (default ~/.tab-sweeper/bridge.sock, or TAB_SWEEPER_SOCKET)
--help, -h       print the usage and exit with 0
```

Tab IDs and restore IDs may be separated by spaces or commas. Tab IDs must be whole numbers.

## Output

On success the tool prints the `result` of the answer as JSON and exits with 0 once all of it is
written, also into a pipe. Objects are indented; lists of objects get one object per line. A reader
that closes the pipe early ends the tool quietly.

## Exit codes

| Code | When | Message (stderr) |
|------|------|------------------|
| 0 | Done | none |
| 1 | The extension refused or failed | `Tab Sweeper: <error>` |
| 1 | No answer within 15 seconds | `No answer from Tab Sweeper within 15 s.` |
| 1 | Another socket error, or an answer that is not JSON | `Tab Sweeper bridge error: ...` or `Unexpected answer from the bridge: ...` |
| 2 | Nothing answers on the socket (`ENOENT`, `ECONNREFUSED`, `ENOTSOCK`) | `Tab Sweeper is not reachable. Check that Chrome is running with Tab Sweeper 1.3 or later, that "Let AI agents manage tabs" is on in its settings, and that "yarn agent:install" was run once in the tab-sweeper folder. (No bridge answers on <socket>.)` |
| 2 | The connection closed before an answer | `The Tab Sweeper bridge closed the connection before answering (Chrome quit, or the extension reloaded). Try again.` |
| 64 | Unknown command or option, missing value, missing or non-numeric IDs | the problem, then the usage |

Errors the extension sends back (exit 1) include:

- `Agent access is off in the Tab Sweeper settings.`
- `Tab Sweeper is not set up yet. Finish the setup in Chrome first.` (`close` only)
- `Name at least one tab ID.` / `Name at least one restore ID.`
- `Unknown request "<type>"`

## status

Request `{ "type": "status" }`. Result:

```json
{
  "version": "1.3.0.4",
  "setupDone": true,
  "rule": { "closeAfterDays": 7, "paused": false, "keptSites": ["kept.test"] },
  "tabs": { "open": 12, "due": 3, "kept": 4 },
  "waitingForOk": 0,
  "restoreList": 17,
  "warning": "Tab Sweeper is loaded from its source folder ..."
}
```

`warning` is present only when the extension does not run as a release copy (002).

## list

Request `{ "type": "list", "dueOnly": false, "fullUrls": false }`. Result:

```json
{
  "rule": { "closeAfterDays": 7, "paused": false, "setupDone": true },
  "now": "2026-12-16T10:00:00.000Z",
  "warning": "...",
  "tabs": [
    {"id": 812, "window": 1, "title": "Old page", "url": "https://old.example/page", "status": "due", "lastOpened": "2026-12-01T09:00:00.000Z", "unusedFor": "15 days"},
    {"id": 815, "window": 1, "title": "Docs", "url": "https://docs.example/", "status": "later", "lastOpened": "2026-12-15T09:00:00.000Z", "unusedFor": "25 h", "closesIn": "6 days"},
    {"id": 820, "window": 1, "title": "Mail", "url": "https://mail.example/", "status": "kept", "lastOpened": "2026-12-16T10:00:00.000Z", "unusedFor": "0 s", "keptBecause": "Active tab"}
  ]
}
```

Order: `due` tabs, longest unused first; then `later` tabs, least time left first; then `kept`
tabs in the order Active tab, Pinned, Playing audio, In a group, Kept site. With `--due`
(`dueOnly`), only `due` tabs. `now` includes the test clock offset (001).

## close

Request `{ "type": "close", "tabIds": [812, 820, 999999] }`. Result:

```json
{
  "closed": [{"id": 812, "title": "Old page", "url": "https://old.example/page", "restoreId": "6f1c..."}],
  "skipped": [
    {"id": 820, "title": "Mail", "reason": "Active tab: always kept."},
    {"id": 999999, "reason": "No open tab has this ID."}
  ]
}
```

Skip reasons: `Pinned: always kept.`, `Active tab: always kept.`, `Playing audio: always kept.`,
`In a group: always kept.`, `Kept site: always kept.`, `No open tab has this ID.`. A tab is closed
whether it is due or not. Closed tabs get restore entries with reason `agent` first.

## keep

Request `{ "type": "keep", "tabIds": [815, 999999] }`. Result `{ "kept": 1, "notOpen": [999999] }`.
`kept` counts the addresses whose countdown restarted; tabs with the same address share one.

## closed

Request `{ "type": "closed", "search": "jira board", "limit": 50, "fullUrls": false }`. Result:

```json
{
  "total": 17,
  "matching": 2,
  "entries": [
    {"restoreId": "6f1c...", "title": "Board", "url": "https://team.example/board", "closedAt": "2026-12-16T09:58:00.000Z", "closedBy": "agent"}
  ]
}
```

Every word must appear in the title or the stored address (case ignored). Newest first. `limit`
defaults to 50 and is kept between 1 and 200. Right after one close of more than 200 tabs the list
is longer (001 FR-021), and `closed` still answers at most 200 entries; `total` counts them all.

## restore

Request `{ "type": "restore", "restoreIds": ["6f1c...", "no-such-id"] }`. Result:

```json
{ "restored": 1, "failed": [], "notInList": ["no-such-id"] }
```

Restored tabs open in the background of the last focused window, start a fresh countdown and leave
the restore list. `failed` lists `{ id, error }` for entries Chrome could not open.
