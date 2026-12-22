# Security policy

## Reporting a vulnerability

Please report security problems privately through
[GitHub private vulnerability reporting](https://github.com/andrei-pisklenov/tab-sweeper/security/advisories/new),
not in a public issue. If that page is not available, contact the maintainer privately through the
contact details on their [GitHub profile](https://github.com/andrei-pisklenov). Include the steps to reproduce
and what an attacker could do. You should get a first answer within a week.

Only the latest version on the default branch is supported with fixes.

## What is in scope

- The extension in `extension/`.
- The agent bridge: the native messaging host `agent/host.mjs`, the CLI `agent/tabs.mjs` and the
  install script `scripts/agent-install.mjs`.

## Security model

The points below describe what Tab Sweeper is designed to guarantee. A way around any of them is a
vulnerability.

- **No access to page content.** The extension has no host permissions and no content scripts. It
  reads tab titles, URLs and favicons through the `tabs` permission. It loads no remote code.
- **No server.** The extension sends your data nowhere itself. Settings live in
  `chrome.storage.sync`, which Chrome Sync copies to your Google account when sync is on (the kept
  sites list included). The restore list, the timestamps and everything else stay in
  `chrome.storage.local` on your computer. The only network requests are the tab favicons that the
  popup and settings page show, loaded from each site's own favicon URL without a referrer.
- **Incognito stays private.** The manifest keeps Tab Sweeper out of incognito windows
  (`"incognito": "not_allowed"`), so it never sees, stores, closes or reports incognito tabs.
- **Nothing closes without a way back.** Every tab closed by Tab Sweeper gets a restore entry
  before it closes.
- **The bridge is local and private to your user.** Chrome starts the native host only for the
  extension ID listed in the host manifest. The host serves a Unix socket at
  `~/.tab-sweeper/bridge.sock`, created with mode `0600` in a folder with mode `0700`, so only your
  user account can connect. Agents can close only the tabs they name; pinned tabs, the active tab of
  each window and the tabs your settings keep are refused by the extension itself.
- **Agents get less than the full URL.** Query strings, fragments and `user:password@` are left out
  of addresses, and of titles that are an address, unless the agent asks for `--full-urls`.

Known limits, not vulnerabilities:

- **Anyone with your user account can use the bridge.** Programs running as your user can connect to
  the socket, just as they could read your browser profile.
- **Tab titles are set by the page.** Agents get a title that is, or starts like, an address
  without its query and fragment, and any title without a `?key=` or `#key=` word and what follows
  it. But a page can put any other text into its own title, and the extension cannot tell such a
  title from one Chrome made up for a page without one. A page without a title of its own that
  removed its query can still show it in its title when the address has spaces in both the path
  and the query (`call back?x y&code=…`), or when the query has no `=` at all.
- **Searching the restore list can confirm a word in a hidden part.** `closed <words>` matches the
  words against the stored full title and address, also without `--full-urls`. Without that flag
  an agent does not get the query, fragment or `user:password@` of a closed tab's address, but the
  `matching` count and which entries come back tell it whether such a hidden part contains a word
  it guessed.
- **Tab titles can carry prompt injection.** Any website sets its own title. AGENTS.md tells agents
  to treat titles and URLs as data, but an AI agent may still be misled; the extension's own refusals
  and the restore list limit the damage. Turn off **Let AI agents manage tabs** if you don't use it.
- **The extension ID is public.** The `key` in `manifest.json` gives every copy of Tab Sweeper the ID
  `cbkiiddmghjkeknlaefiealdogfhkcbh`, so the bridge works for everyone who clones the repository. An
  extension loaded unpacked with the same key gets the same ID; loading one needs Developer mode and
  access to your Chrome.
