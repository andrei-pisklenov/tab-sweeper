# Data Model: Tab Auto-Close

All data lives in `chrome.storage`; the service worker keeps nothing in memory that it must not
lose (research R4).
Names below are the storage keys and fields as the code uses them.

## Settings (`chrome.storage.sync`, key `settings`)

Read and written through `getSettings` / `saveSettings`, which run `normalizeSettings`
(`extension/core.js`). An invalid or missing field falls back to its default.

| Field | Type | Default | Rule |
| --- | --- | --- | --- |
| `days` | number | 7 | Finite and greater than 0. Only the setup and settings pages cap it at 3650 (`MAX_DAYS` in `options.js`). Decimals allowed. |
| `whitelist` | string[] | `[]` | Kept sites. Each entry goes through `normalizeDomain`; empty entries and duplicates are dropped. A string is split on new lines and commas. |
| `keepAudible` | boolean | true | Anything but `false` counts as true. |
| `keepGrouped` | boolean | true | Anything but `false` counts as true. |
| `confirmLarge` | boolean | true | Large-batch guard on or off. |
| `confirmAbove` | integer | 10 | 1 to 999 (`MAX_CONFIRM_ABOVE`), else the default. Kept while the guard is off. |
| `paused` | boolean | false | Only `true` counts as paused. |
| `agentAccess` | boolean | true | Owned by specs/003-agent-bridge. |

## Last-opened record (`chrome.storage.local`, key `t:<url>`)

- Value: milliseconds since the epoch. One per URL (`tab.url`, or `tab.pendingUrl` while loading).
- Written and removed as described in research R2 and R12. Tabs with the same URL share it.

## Restore entry (`chrome.storage.local`, key `closed`)

An array, newest first, at most 200 entries (`MAX_CLOSED_ENTRIES`), except right after one close of
more tabs, whose entries are all kept until the next close.

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string (UUID) | Restore ID; also used by Undo and by agents. |
| `batch` | string (UUID) | The same for every tab one check closed. Older entries may lack it. |
| `reason` | `alarm` \| `startup` \| `manual` \| `setup` \| `agent` | What closed the tab. The popup shows "Automatic check", "When Chrome started", "Close now", "Setup", "Closed by an agent". `agent` belongs to specs/003-agent-bridge. |
| `closedAt` | number (ms) | When the check closed the tab. |
| `title` | string | The tab title, or the URL when there is none. |
| `url` | string | The full URL, query and fragment included, so the tab reopens exactly. |
| `favIconUrl` | string | Empty when the icon URL was longer than 8192 characters. |

Lifecycle: added before the tab closes; removed again if the tab could not be closed; removed when
restored; dropped when 200 newer entries exist; all removed by **Clear list** (Undo puts them back,
merged by `id` and sorted by `closedAt`).

## Hold (`chrome.storage.local`, key `held`)

`{ count, since }`: how many due tabs an automatic check held back, and since when (ms).

```text
absent --(automatic check: due > confirmAbove, guard on)--> held
held   --(automatic check, any due count > 0, guard on)--> held (count updated, since kept)
held   --(Close now)--> absent
held   --(popup opens / Keep, `syncHeld`: no tab due, or guard off)--> absent
held   --(automatic check with guard off, or nothing due)--> absent (due tabs close)
```

Turning the guard off in the settings does not remove `held` by itself. Until the popup opens, a
Keep runs or the next automatic check comes, the badge still shows the held count.

## Session and check state

| Key | Area | Meaning |
| --- | --- | --- |
| `sessionStart` | session | Start of the current browser session. Its absence marks a new session (research R3), except after a self-reload for a new release, which carries it over (specs/002-release-self-update, SelfReloadNote). |
| `startupAt` | local | The same time, readable by `loadContext` for the restore window. |
| `setupDone` | local | `true` once the setup is finished. Before that nothing closes. |
| `unseenClosed` | local | Tabs closed by `alarm` or `startup` checks since the popup was last opened; the blue badge. |
| `lastCheck` | local | `{ at, reason, closed, skipped?, held?, entryIds? }` of the last check. `skipped` is `setup` or `paused`. |
| `testTimeOffsetMs` | local | Test-only clock shift in ms (research R10). Never set by the UI. |
| `testNowMs` | local | Test-only stopped clock: "now" in ms since the epoch, overrides `testTimeOffsetMs` (research R10). Never set by the UI. |
| `selfReload` | local | Owned by specs/002-release-self-update. |
| `bridge` | session | Owned by specs/003-agent-bridge. |
| `u:<tabId>` | session | The URL the tab shows, so a tab that closes or moves on can drop that URL's last-opened record (research R12). Rebuilt at every check. |

## Alarm

`check`: first after 30 minutes, then every 30 minutes (`CHECK_PERIOD_MINUTES`). `ensureAlarm`
recreates it if it is missing or has another period.

## Derived: tab evaluation

`evaluateTabs` (`extension/core.js`) turns each open tab into
`{ tab, lastOpened, age, protectedBy, due }`; `evaluateOpenTabs` adds `timeLeft`:

- `protectedBy`: `pinned`, `active`, `audio`, `group`, `whitelist` or null, in that order.
- `due`: not protected and `age` greater than `days` in milliseconds.
- `timeLeft`: the limit minus `age`. The popup evaluates at the next alarm time to say how many
  tabs the next check will close.
