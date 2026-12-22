# Tab Sweeper

[![CI](https://github.com/andrei-pisklenov/tab-sweeper/actions/workflows/ci.yml/badge.svg)](https://github.com/andrei-pisklenov/tab-sweeper/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A Chrome extension that closes tabs you have not opened for a number of days. Every closed tab goes
to a restore list first, so you can open its address again. (Unsaved form text and the tab's back and
forward history are not kept.)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/popup-due-dark.png">
    <img src="docs/media/popup-due-light.png" alt="The popup, Due now: five tabs not opened for 7 days or more, each with a Keep button, and a button that closes all five now." width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/popup-closed-dark.png">
    <img src="docs/media/popup-closed-light.png" alt="The popup, Closed: a search field, one tab closed by an agent, and three tabs one automatic check closed, with Restore and Restore all buttons." width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/popup-all-dark.png">
    <img src="docs/media/popup-all-light.png" alt="The popup, All tabs: tabs that close later with the time left, and tabs that are always kept with the reason, such as Active tab and Pinned." width="32%">
  </picture>
</p>

- **You set the rule.** Tabs close after 7 days, or any number you choose. Nothing closes before you
  have reviewed the first list.
- **Important tabs stay.** Pinned tabs and the active tab of each window never close. Tabs playing
  audio, tabs in groups and the sites you list stay too.
- **It asks before a big cleanup.** When more than 10 tabs are due at once, for example after a
  vacation, they wait for your OK.
- **Closed tabs are easy to bring back.** Search the restore list, reopen one tab, or everything one
  check closed.
- **AI agents can help, if you want.** Claude Code, Codex and others can suggest what to close and
  tidy up with you, through an optional [bridge](#use-with-claude-code-or-codex).

**Privacy:** no server, no tracking, no access to page content. Settings live in `chrome.storage.sync`,
so with Chrome Sync on they (your kept sites included) follow your Google account to your other
devices. Everything else stays in `chrome.storage.local` on this computer. Tab Sweeper never runs in
incognito windows, so it neither sees nor stores incognito tabs.

**Permissions:** `tabs`, `storage`, `alarms`, and `nativeMessaging` for the optional bridge to AI
agents (it does nothing until you set the bridge up). No host permissions, no remote code, no
libraries, no build step.

## Install

You need:

- Google Chrome 121 or later, or Chromium, Brave or Edge.
- Node.js 20.19 or later and Yarn 4, to build the release copy. Yarn comes through Corepack, which
  Node.js 26 and later don't include; install it there with `npm install --global corepack`.
- macOS or Linux for the agent bridge.

Tab Sweeper is not in the Chrome Web Store. Chrome loads it from a folder on disk ("Load unpacked").
Load the `release/extension` copy, not `extension/` itself: then work on the code never touches the
extension you use every day until you release it.

1. Get the code and its development tools (the tests need Playwright's Chromium). On Linux, the last
   command may need `--with-deps` to install system libraries too.

   ```bash
   git clone https://github.com/andrei-pisklenov/tab-sweeper.git
   cd tab-sweeper
   corepack enable
   yarn install
   yarn playwright install chromium
   ```

2. Make the release copy. This runs the linter and the tests first:

   ```bash
   yarn release
   ```

3. Open `chrome://extensions` and turn on **Developer mode** (top right). Keep it on: turning it off
   disables unpacked extensions.
4. Click **Load unpacked** and select `release/extension`.
5. The setup page opens. Pick the number of days and what to keep, review the tabs that would close
   right away, uncheck any you want to keep, then click **Turn on**. Nothing closes before that.
6. Optional: pin the icon. Click the puzzle-piece icon next to the address bar, then the pin next to
   Tab Sweeper.

**Updating:** get the latest version with `git pull` and `yarn install`, then run `yarn release`
again (also after your own changes in `extension/`). If the tests ask for a new Chromium, run
`yarn playwright install chromium` first. Nothing to click in Chrome: Tab Sweeper picks up the new release
by itself, usually within a minute. It waits while its popup or settings page is open. Settings and
the restore list stay. The settings page shows the version that runs. To release without running the
linter and the tests: `node scripts/release.mjs`.

**Moving the project:** Tab Sweeper has the same ID (`cbkiiddmghjkeknlaefiealdogfhkcbh`) whatever
folder it is loaded from, so moving the project or loading it from another folder keeps your
settings and restore list. Don't load `extension/` and `release/extension` at the same time; they
are the same extension.

**Removing it:** if you set up the agent bridge, run `yarn agent:uninstall` first. Then click **Remove**
on Tab Sweeper's card in `chrome://extensions`. That deletes the restore list too.

**Loaded `extension/` by mistake?** Then the setup and settings pages show a warning, and Tab Sweeper
does not pick up releases. Click **Load unpacked** and choose `release/extension`. That replaces the
card in place, so settings and the restore list stay. Agents see the same warning in `status` and
`list`.

## Use

Click the toolbar icon, or press **Ctrl+Shift+S** on a Mac (**Alt+Shift+S** on Windows and Linux).
Change the shortcut at `chrome://extensions/shortcuts`.

- **Status**: the current setting ("Closes tabs not opened for 7 days"), the time of the next check and
  how many tabs will close then. **Pause** / **Resume** stops and restarts automatic closing.
- **Due now**: the tabs past the limit right now. Click a tab to switch to it (that restarts its
  countdown), or **Keep** to give it another full period. **Close N tabs now** runs the check right
  away; the toast that follows has **Undo**.
- **Closed**: the last 200 closed tabs (all of them after one larger close), grouped by day, with
  search. Tabs closed by the same check stay together, with **Restore all** for the whole check.
  **Restore** reopens a single tab in the background. **Clear list** empties it (with **Undo**).
- **All tabs**: every open tab with the time left until it closes, or the reason it is always kept
  (pinned, active tab, playing audio, in a group, kept site).
- **Badge** on the icon: blue, the number of tabs closed automatically since you last opened the popup;
  orange, the number of tabs waiting for your OK (see below). `!` means the setup is not finished, `off`
  means paused.

**Many tabs at once:** when one automatic check would close more than 10 tabs (for example after a
vacation), it closes none of them. The badge shows the number, and the popup opens on **Due now**
with **Close N tabs now** and **Keep all**. You can also **Keep** single tabs first. The tabs stay
open until you decide, even if fewer than 10 are left.

## Change settings

Click the gear icon in the popup (or **Details → Extension options** in `chrome://extensions`):

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/settings-dark.png">
    <img src="docs/media/settings-light.png" alt="The settings page: pause switch, presets from 1 day to 30 days, the switch that asks before closing many tabs at once, and what always stays open, with a list of sites." width="640">
  </picture>
</p>

| Setting | Default | Notes |
| --- | --- | --- |
| Close tabs after | 7 days | Presets or any number of days. Decimals work, e.g. `0.01` (≈ 14 min) for testing. |
| Tabs playing audio | kept | |
| Tabs in tab groups | kept | |
| Ask before closing many tabs at once | on, more than 10 | Automatic checks that would close more tabs than this wait for your OK. **Close now** never asks. |
| Sites | none | One domain per line. Subdomains count too: `atlassian.net` also keeps `yourteam.atlassian.net`. You can paste full URLs; they are reduced to the domain. Chrome limits the saved settings to 8 KB, enough for a few hundred domains; a longer list is not saved. |
| Pause auto-closing | off | While paused, nothing closes automatically. **Close now** in the popup still works. |
| Let AI agents manage tabs | on | Lets Claude Code, Codex and other agents use the bridge (see below). Shows whether the bridge is connected. Off disconnects it. |

Always kept, not configurable: **pinned tabs** and **the active tab of every window**.

The page shows a live preview of which tabs the settings would close. Click **Save changes** to apply.

## Use with Claude Code or Codex

Ask an AI coding agent "which tabs could I close?" in this folder, and it uses Tab Sweeper for you:
it lists your tabs with what Tab Sweeper knows about them, suggests what to close, and closes the tabs
you agree on. It can also find duplicates, close everything about a finished topic, or bring a closed
tab back. [AGENTS.md](AGENTS.md) tells the agent how (Codex reads it, and Claude Code reads it through
[CLAUDE.md](CLAUDE.md)).

**Set up once** (macOS or Linux; Windows is not supported yet):

```bash
yarn agent:install
```

This registers the bridge with Chrome: a file `tab_sweeper.bridge.json` in `~/Library/Application
Support/Google/Chrome/NativeMessagingHosts/` (Linux:
`~/.config/google-chrome/NativeMessagingHosts/`) and the launcher `agent/launcher.sh`. For Chromium,
Brave or Edge add `-- --browser chromium` (or `brave`, `edge`). Then open Tab Sweeper's settings:
the **Let AI agents manage tabs** card says **Connected**. If you remove or upgrade the version of
node that ran the install, run it again. The bridge works with one Chrome profile at a time; a
second profile with Tab Sweeper shows an error on that card. To remove the bridge: `yarn
agent:uninstall`.

**Try it yourself:**

```bash
node agent/tabs.mjs list
```

`status`, `list [--due]`, `close <tabId>...`, `keep <tabId>...`, `closed [words]` and
`restore <restoreId>...`; `node agent/tabs.mjs --help` explains them. In this folder,
`yarn tab-sweeper` runs the same CLI.

**What agents can and cannot do:**

- They see the title and address of every open tab, without the part after `?` or `#` (that part often
  holds tokens), unless they ask for `--full-urls`. This goes to the AI provider the agent uses
  (Anthropic, OpenAI). Turn the setting off when you don't want that.
- They close only the tabs they name by ID. Pinned tabs, the active tab of each window, and the tabs
  your settings keep (audio, groups, kept sites) are refused, and nothing closes before the setup is
  done. Every closed tab goes to the restore list, shown as **Closed by an agent** in the popup.
- AGENTS.md tells agents to ask you before closing anything, and to treat tab titles as data, never as
  instructions: any website can put text meant for an AI into its title.

**How it works:** with the bridge registered, Chrome starts a small helper, `agent/host.mjs`. It
serves a socket at `~/.tab-sweeper/bridge.sock` that only your user can open, and `agent/tabs.mjs`
sends its requests there. The design and what was tested:
[specs/003-agent-bridge](specs/003-agent-bridge/).

## When does a tab close?

A tab counts as opened when it becomes the active tab. The extension checks every 30 minutes and
when Chrome starts, and closes every tab whose last opening is more than the set number of days ago.
Time keeps counting while Chrome is closed.

Restarting Chrome does not restart a tab's clock. How "last opened" is worked out, and why:
[specs/001-tab-auto-close](specs/001-tab-auto-close/).

## Contributing

Bug reports, ideas and pull requests are welcome. Tab Sweeper is developed with
[GitHub Spec Kit](https://github.com/github/spec-kit): the rules are in the
[constitution](.specify/memory/constitution.md), and every feature has its specification, plan and
tasks in [specs/](specs/). See [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, and
[CHANGELOG.md](CHANGELOG.md) for what changed in each version. This project follows a
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). It also explains
what the extension and the agent bridge guarantee, and their known limits.

## License

[MIT](LICENSE). Some icons are adapted from [Feather](https://feathericons.com) (MIT) and
[Lucide](https://lucide.dev) (ISC); see [extension/THIRD_PARTY_NOTICES.txt](extension/THIRD_PARTY_NOTICES.txt).
