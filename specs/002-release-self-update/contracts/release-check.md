# Contract: Release Check and Source-Folder Warning

## `checkForRelease()` (service worker, `extension/worker/release.js`)

Internal to the extension; the tests call it through the worker (`serialized(checkForRelease)`).

| Result | When | Effect |
| --- | --- | --- |
| `"source"` | The loaded version is not four numbers (`isReleaseCopy()` is false). | Nothing. Never reloads. |
| `"current"` | The manifest on disk has the loaded version, has no version, or cannot be fetched or parsed. | Nothing. |
| `"waiting"` | A different version is on disk and an extension tab or popup is open, before the wait for the bridge or right before the reload. | Nothing (a note written for the reload is removed); a later check tries again. |
| `"reloading"` | A different version is on disk and no extension page is open. | Waits for a running bridge connection attempt, writes the `selfReload` note, looks for open pages once more, then calls `chrome.runtime.reload()`. The caller usually never sees the result, because the worker stops. |

Triggers:

- Worker start (after the session is set up and the startup check, if any).
- Every `check` alarm (every 30 minutes).
- `chrome.tabs.onActivated`, when the last check is at least 60 seconds ago.

## Source-folder warning for agents

When `isReleaseCopy()` is false, the bridge answers to `status` and `list` carry:

```json
{
  "warning": "Tab Sweeper is loaded from its source folder (tab-sweeper/extension), where the code is edited: it does not update itself, and a reload can pick up unfinished changes. In chrome://extensions, click \"Load unpacked\" and choose tab-sweeper/release/extension (run yarn release first if it does not exist). That replaces this copy and keeps all settings and closed tabs."
}
```

A release copy leaves the field out. The rest of these answers is specified in
`specs/003-agent-bridge/`.

## Setup and settings pages (`extension/options.html`)

| Element | Shown when | Content |
| --- | --- | --- |
| `#sourceWarning` | `isReleaseCopy()` is false, on the setup page and the settings page | Heading "Loaded from the source folder"; the same advice as the agents' warning. |
| `#versionText` | Settings page only | `Tab Sweeper <running version>`, for example `Tab Sweeper 1.3.0.2`. |
