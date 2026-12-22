# Changelog

All notable changes to Tab Sweeper. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/). Release copies made with
`yarn release` add a fourth number (`1.3.0.2`); only the first three are listed here.

## [Unreleased]

### Fixed

- In the first-run setup, a tab you unchecked was checked again after another preset hid it from
  the preview and brought it back, so turning Tab Sweeper on closed it. It stays unchecked now.
- When one close covered more than 200 tabs (a first-run setup, **Close now**, or a check with the
  large-batch guard off), the tabs past the 200th closed without a restore entry. The restore list
  now keeps a whole batch, even a larger one, until the next close.
- A kept-sites line starting with `#` still kept the sites after a comma on that line. The whole
  line is a comment now. The popup also opened on **Due now** after the large-batch guard was
  turned off while tabs waited for an OK; it opens on **Closed** then.
- A single tab closed by an agent showed in the popup's restore list without "Closed by an agent";
  only several tabs closed together had the label. Every agent close now shows it.
- An open settings page ignored settings changed elsewhere, such as **Pause** in the popup, and
  its next **Save** wrote the old values back, which could resume automatic closing. It now takes
  such changes and keeps your unsaved edits.
- The settings page's preview said tabs "would close at the next check" also when the large-batch
  guard would hold them for an OK. It now says they would wait for your OK in the popup.
- The popup kept showing the time of a check that had already run when that check closed
  nothing; it now moves on to the next check. It also opened on an empty **Due now** when the tabs
  that waited for an OK had been closed in the meantime; it now opens on **Closed** then, if tabs
  were closed automatically.
- When the user allowed Tab Sweeper in incognito, it stored the addresses of incognito tabs on
  disk, closed old ones into the restore list and showed them to agents. Tab Sweeper now never
  runs in incognito windows.
- The bridge host removed whatever file it found at its socket path when nothing answered there,
  so a socket path set by hand could delete one of your files. It now removes only a socket left
  behind by an earlier host, and creates its socket with mode `0600` from the start.
- On macOS, `node agent/tabs.mjs` cut its answer off after 64 KiB when an agent read it through a
  pipe, so `list` or `closed` with a few hundred tabs or entries gave broken JSON. The whole answer
  now arrives.
- A release could close a Tab Sweeper popup or settings page opened in the seconds while the
  reload waited for the agent bridge. It now looks for open pages again right before reloading.
- The settings page's preview showed the tabs due at that moment, while it said what the next
  check would close. It now shows what the next check would close.
- A tab opened in the background right after Chrome started could take over the old "last opened"
  time of a tab with the same address that was closed before Chrome quit, and close too early.
  Closing a tab, or leaving its page, now forgets that time at once.
- Agents got the content of a `data:` page without a title of its own when it had right-to-left
  letters, because Chromium wraps such a title in direction marks. Usage errors about tab or
  restore IDs in `agent/tabs.mjs` now also print the usage, as the others do.
- Agents got the `user:password@` of an address shown with `view-source:`, and the whole content
  of a `view-source:data:` page. The address inside `view-source:` now follows the same rules.
- Agents could still get a removed query through the title of a page without a title of its own
  when its address had a space in the path, an internationalized host, or a file name with a
  space. Titles now also lose everything from a `?key=` or `#key=` word on; a real title that
  quotes such a word loses it too.
- Agents got the address of a page without a title of its own, query and fragment included, as
  the tab's title. Such titles now come the way the address does: without query, fragment and
  `user:password@`, unless the agent asks for full URLs.
- When a tab closed between a check's tab query and the close, Chrome stopped closing at that tab,
  and the tabs it had already closed lost their restore entries. They now keep them.
- Agents got `file:` URLs as `file:/path` (missing `//`).
- The usage of `node agent/tabs.mjs` did not name `--help` and `-h`, although both work. It does
  now.
- Requests named after inherited object properties (`constructor`, `toString`) no longer reach a
  handler; the bridge answers "Unknown request".

### Added

- MIT license, contributing guide, security policy, code of conduct, issue and pull request
  templates, continuous integration on GitHub Actions, Dependabot, ESLint (`yarn lint`).
- `extension/THIRD_PARTY_NOTICES.txt` with the licenses of the icon outlines adapted from Feather
  and Lucide.

### Changed

- Yarn 4 (through Corepack) instead of npm: `yarn release`, `yarn agent:install` and so on. New
  package versions must be a week old before Yarn installs them.
- Development follows [GitHub Spec Kit](https://github.com/github/spec-kit) 1.5.1. The constitution
  (`.specify/memory/constitution.md`) holds the project rules, and `specs/` holds the specification,
  plan and tasks of each existing feature. They replace `NOTES.md` and the developer sections of the
  README and the contributing guide.

## [1.3.0] - 2026-11-29

### Added

- Bridge for AI agents (Claude Code, Codex): `yarn agent:install` registers a native messaging
  host, and `node agent/tabs.mjs` lists, closes, keeps and restores tabs. Pinned, active and kept tabs
  are refused, every closed tab goes to the restore list, and URLs come without query and fragment.
- Setting **Let AI agents manage tabs**, with the connection state.
- The settings page shows the running version.
- A warning on the setup and settings pages (and for agents) when Chrome loads the source folder
  `extension/` instead of `release/extension`.

### Changed

- Only release copies reload themselves for a new release; a copy loaded from `extension/` never does.

## [1.2.0] - 2026-11-12

### Added

- Tab Sweeper reloads itself when `yarn release` puts a new version on disk, so a release needs no
  click in `chrome://extensions`. It waits while its popup or settings page is open.

## [1.1.0] - 2026-11-12

### Added

- Fixed extension ID (manifest `key`), so data survives loading from another folder.
- `yarn release` copies `extension/` to `release/extension/`, the folder Chrome loads.
- Large-batch guard: an automatic check that would close more than 10 tabs waits for an OK.
- **Restore all** for the tabs one check closed, and the **All tabs** view.

## [1.0.0] - 2026-11-12

### Added

- First version: closes tabs not opened for a number of days, first-run setup with a preview, restore
  list, kept sites, pause, badge, keyboard shortcut.
