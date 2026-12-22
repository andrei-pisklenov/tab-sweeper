# Contract: Messages from the Pages to the Service Worker

The popup and the setup/settings page never close or restore tabs themselves (the one exception:
**Done** on the setup page closes the page's own tab, which needs no restore entry). They send a message
with `chrome.runtime.sendMessage({ type, ...payload })` (`send()` in `extension/ui-common.js`), and
the service worker handles it (`pageHandlers` in `extension/background.js`).

## Envelope

- Request: `{ type: string, ...payload }`.
- Response: `{ ok: true, result }` or `{ ok: false, error: string }`.
- A `type` that is not an own property of the handler table (`ownHandler`), for example
  `constructor` or `toString`, gets no handler: the listener returns `false` and sends no
  response, so `send()` fails.
- Handlers run one at a time through `serialized`, after every earlier storage update.

## Messages

| `type` | Payload | `result` | Effect |
| --- | --- | --- | --- |
| `closeNow` | none | `{ closed, entryIds }`, or `{ closed: 0, skipped: 'setup' }` before setup | Runs a `manual` check: closes every due tab, also while paused and above the large-batch limit, and ends a hold. |
| `restore` | `{ ids: string[] }` | `{ restored, failed: [{ id, error }] }` | Reopens the entries in the background of the last focused window, oldest first, with a fresh countdown, and takes them off the list. |
| `clearClosed` | none | none | Empties the restore list. |
| `putBackClosed` | `{ entries }` | none | Merges entries back into the list (Undo of Clear list). |
| `keepTabs` | `{ tabIds: number[] }` | `{ kept }` | Gives each open tab a fresh countdown, then updates or ends a hold. |
| `completeSetup` | `{ closeTabIds, keepTabIds }` | `{ closed, entryIds }` | Keeps the `keepTabIds`, sets `setupDone`, closes the `closeTabIds` except pinned and active tabs and the sender's own tab (reason `setup`). |
| `popupOpened` | none | none | Resets the blue badge count and updates or ends a hold. |
| `connectBridge` | none | none | Owned by specs/003-agent-bridge. |

## Guarantees

- Fixed keep rules apply in the worker, whatever a page sends (`completeSetup` filters pinned and
  active tabs again).
- Every close goes through `closeTabs`, which writes the restore entries first.
