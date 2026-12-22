# Data Model: Release Copy and Self-Update

## SourceManifest (`extension/manifest.json`)

| Field | Type | Rule |
| --- | --- | --- |
| `version` | string | Exactly three numbers: `^\d+\.\d+\.\d+$` (for example `1.3.0`). `scripts/release.mjs` throws on anything else. |
| `key` | string | Public key that fixes the extension ID to `cbkiiddmghjkeknlaefiealdogfhkcbh`. Copied unchanged. |
| all other fields | — | Copied unchanged into the release manifest. |

## ReleaseManifest (`release/extension/manifest.json`)

| Field | Type | Rule |
| --- | --- | --- |
| `version` | string | `<SourceManifest.version>.<releaseNumber>`, four numbers (`^\d+\.\d+\.\d+\.\d+$`). |
| all other fields | — | Equal to the source manifest. Written as JSON with two-space indent and a final newline. |

**releaseNumber** (integer, 1 to 65535):

- `previousRelease` = the fourth part of the release manifest on disk if its version starts with
  `<source version>.`, otherwise 0 (no release folder, or another source version).
- **Unchanged release**: no file copied, none removed, `previousRelease > 0`, and the release
  manifest on disk equals the one the script would write. Then the number stays and the manifest is
  not written.
- **Otherwise**: `releaseNumber = (previousRelease % 65535) + 1`, and the manifest is written last.

## ReleaseFolder (`release/extension/`)

- Holds every file of `extension/` byte for byte (names that start with a dot are skipped), plus
  the ReleaseManifest.
- A file is written only when its bytes differ from the source. Files that the source no longer has
  are removed. The folder is never deleted as a whole.
- Not in git (`.gitignore`: `release/`).

## Loaded version vs version on disk

| Source | Read with | Meaning |
| --- | --- | --- |
| Loaded version | `chrome.runtime.getManifest().version` | The code the worker runs. |
| Version on disk | `fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })` | The newest complete release. |

**Copy kind** (`isReleaseCopy(version)` in `core.js`): four-part version → release copy; anything
else → source folder.

## SelfReloadNote (`chrome.storage.local`, key `selfReload`)

| Field | Type | Meaning |
| --- | --- | --- |
| `at` | number (ms since epoch) | When the worker decided to reload. |
| `sessionStart` | number or undefined | `sessionStart` from `chrome.storage.session` at that moment. |
| `from` | string | Loaded version before the reload. |
| `to` | string | Version on disk the reload goes to. |

Lifecycle:

1. Written by `checkForRelease()` right before `chrome.runtime.reload()`.
2. Read and removed by the next worker's `initSession()`, only when `chrome.storage.session` has
   no `sessionStart` (the reload cleared it).
3. Accepted if `sessionStart` is a number and `0 <= now - at < 30000` ms: the worker writes
   `sessionStart` back to `chrome.storage.session` and does not run the startup check.
4. Otherwise ignored: the start counts as a new browser session (`sessionStart` and `startupAt`
   set to now, startup check runs).

## Release check result (`checkForRelease()`)

State per call, not stored:

```text
loaded version has 3 parts ───────────────────────────────► "source"   (never reloads)
manifest on disk unreadable, or same version ─────────────► "current"
different version, an extension tab or popup is open ─────► "waiting"  (next check tries again)
different version, nothing open ─► wait for bridge attempt ─► write SelfReloadNote ─► page open now?
    yes ─► remove the note ─► "waiting"
    no  ─► reload ─► "reloading"
```

"Different" includes a lower number: after release 65535 the numbering starts again at 1.

`lastReleaseCheck` (in memory only) holds the time of the last call; a tab switch checks again only
when it is at least 60 seconds old.

## SourceCopyWarning

One fixed text (`SOURCE_COPY_WARNING` in `worker/agent-requests.js`) for agents, and the same message as the
`#sourceWarning` card in `options.html`. Shown or sent only when `isReleaseCopy()` is false.
