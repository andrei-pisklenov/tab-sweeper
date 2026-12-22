# Research: Agent Bridge

Decisions behind the bridge delivered in 1.3.0, the alternatives that were tried or ruled out, and
the Chrome behavior the design relies on, with how each was checked. Chromium versions are the ones
the checks ran on.

## R1. The extension connects out through native messaging

**Decision**: The service worker calls `chrome.runtime.connectNative('tab_sweeper.bridge')`. Chrome
starts the host `agent/host.mjs` and talks to it over stdin and stdout. This needs the
`nativeMessaging` permission, the only permission the bridge adds.

**Rationale**: Nothing outside Chrome can call into an extension. `externally_connectable` only
admits web pages and other extensions, and the DevTools protocol needs Chrome started with a
debugging flag. Chrome starts a native host only if a host manifest with that name lists the
extension ID in `allowed_origins`. The fixed extension ID from 1.1 (see 002) makes one manifest work
for everyone who clones the repository.

**Alternatives considered**:

- `externally_connectable`: admits web pages and other extensions only, not local programs.
- The DevTools protocol: needs Chrome started with a debugging flag.
- A WebSocket from the worker to `ws://127.0.0.1`: works without any permission (checked). Rejected:
  the worker can only connect while it is awake, which can be up to 30 minutes after a server
  starts; the connection took 17 to 30 seconds to open in the test; and any local program could
  pose as the server.
- `fetch` to localhost: works if the server sends `Access-Control-Allow-Origin` (checked). Rejected
  for the same reasons as the WebSocket.

## R2. An open native port keeps the worker awake

**Finding**: Checked in Chromium 158 with a raw launch and no DevTools attached, so nothing else
kept the worker alive. With an open native port the worker ran through the whole 70-second test.
Without one, it stopped about 30 seconds after its last activity.

**Decision**: Accept it. The worker keeps the port in memory (`bridgePort`), and a new worker
connects again.

**Consequence**: While the bridge is connected, the worker never sleeps, and a node process runs
next to Chrome. Turning "Let AI agents manage tabs" off removes both.

## R3. A Unix socket in a private folder for the CLI

**Decision**: The host serves `~/.tab-sweeper/bridge.sock`. The folder gets mode `0700` and the
socket mode `0600`, so only the user's account can connect. The protocol is one JSON object per
line in each direction (see `contracts/socket-protocol.md`). `TAB_SWEEPER_SOCKET`, and the CLI
option `--socket`, change the path; the tests use a socket in the temp folder, because Unix socket
paths are limited to about 104 bytes.

**Rationale**: The CLI is a short-lived process per request, and the host lives as long as Chrome's
port. A socket file lets the CLI find the host without knowing its process. The folder mode also
covers the short moment between creating the socket and setting its mode. The host sets the folder
mode only for the default folder.

**Alternatives considered**: None recorded.

**Checked by**: `tests/agent.spec.mjs`, "the host serves the default socket in a private folder":
a host started with `HOME` in a temp folder serves `~/.tab-sweeper/bridge.sock` with modes `0700`
and `0600`, exits with 0 when stdin closes, and leaves the socket file in place.

## R4. Registering the host per browser and operating system

**Decision**: `scripts/agent-install.mjs` (`yarn agent:install`) writes the host manifest
`tab_sweeper.bridge.json` into the browser's user-level `NativeMessagingHosts` folder and writes the
launcher `agent/launcher.sh`. `--browser` picks Chrome (default), Chromium, Brave or Edge;
`--uninstall` removes both files. The manifest lists `chrome-extension://<id>/` in
`allowed_origins`, with the ID computed from the `key` in `manifest.json`.

| Browser | macOS (under `~/Library/Application Support/`) | Linux (under `~/.config/`) |
|---------|-----------------------------------------------|----------------------------|
| Chrome | `Google/Chrome/NativeMessagingHosts/` | `google-chrome/NativeMessagingHosts/` |
| Chromium | `Chromium/NativeMessagingHosts/` | `chromium/NativeMessagingHosts/` |
| Brave | `BraveSoftware/Brave-Browser/NativeMessagingHosts/` | `BraveSoftware/Brave-Browser/NativeMessagingHosts/` |
| Edge | `Microsoft Edge/NativeMessagingHosts/` | `microsoft-edge/NativeMessagingHosts/` |

**Rationale**: Windows registers native hosts through the registry, which the script does not
write, so it stops there with a message. The launcher is needed because of R5.

**Checked by**: only the Chrome row on macOS was run: the maintainer's Chrome reads the manifest
that `yarn agent:install` wrote to `Google/Chrome/NativeMessagingHosts/`, and the CLI reaches it
(2026-12-19, Tab Sweeper 1.3.0.6). The tests install with `--dir` into their own profile
(`installBridge` in `tests/fixtures.mjs`, R6), so they cover the manifest and the launcher but not
the default folders. The other rows and the stop on Windows were not run.

## R5. The launcher starts node by its full path

**Finding**: Chrome started from the Dock gets launchd's minimal PATH, so a host started as
`node host.mjs` would not find node.

**Decision**: `agent/launcher.sh` runs `exec <full path of node> <full path of host.mjs>`, with the
node that ran the install. If that node is removed or upgraded, the install has to run again.

**Checked by**: the tests start Chromium with `PATH=/usr/bin:/bin` (`DOCK_ENV` in
`tests/fixtures.mjs`), and the first bridge test checks that the launcher contains node's full path.

## R6. Tests register the host in their own profile

**Finding**: With a custom `--user-data-dir`, Chromium looks for user-level host manifests in
`<user-data-dir>/NativeMessagingHosts/`.

**Decision**: The tests register the host there (`agent-install.mjs --dir ... --launcher ...
--socket ...`), never in the real browser. Chrome's own folder is
`~/Library/Application Support/Google/Chrome/NativeMessagingHosts/` on macOS.

## R7. A connection attempt waits for the host before the next one may cancel it

**Finding**: A port disconnected while Chrome is still starting the host
leaves the host running, with stdin open, until Chrome quits. It was seen when the setting was
toggled quickly: the orphaned host kept the socket. Disconnecting a host that has started closes its
stdin; it gets EOF and exits.

**Decision**: Connection attempts run one at a time (`connectBridge()`); a call during an attempt
runs it once more afterwards. An attempt waits for the host's `hello`, its `hostError`, or the
disconnect, at most 5 seconds, before the next attempt may disconnect it. A self-reload for a new
release waits for a running attempt too (see 002). Whether a reload during a host start would leave
an orphan was not tested.

**Checked by**: `tests/agent.spec.mjs`, "agent access: the settings page shows the state, and
turning it off cuts agents off", which turns the setting off and on four times in a row and expects
a working bridge.

## R8. The socket file stays when a host exits

**Decision**: A host never removes the socket file when it exits, because the next host may already
serve it. When a host starts and finds the file:

- If nobody answers on it and it is a socket, the host removes it and binds again. A file that is
  not a socket (a socket path set by hand can name any file) stays, and the host gives up with
  "<path> exists and is not a socket. Choose another socket path." (bug `host-removes-non-socket`:
  it used to remove any such file).
- If a host answers (the previous one on its way out), it waits and tries again, 20 times 150 ms,
  about 3 seconds in all.
- If a host still answers after that, it gives up with "Another Tab Sweeper bridge already serves
  ... (Tab Sweeper in a second Chrome profile?)". The host sends this as `hostError`, and the
  settings page shows it.

`EEXIST` is handled like `EADDRINUSE`: another host removed a stale file and bound it first.

The socket is created with umask `0o177`, so it has mode `0600` from the moment `listen()` makes
it, not only after the `chmod` that follows (which stays as a second step).

**Consequence**: Two Chrome profiles with Tab Sweeper and the bridge are not supported.

## R9. Guardrails sit in the extension, not in the agent's instructions

**Decision**: The extension enforces every rule, whatever an agent was told:

- Requests name tab IDs; there is no "close all".
- Pinned, active and kept tabs are refused with their reason (`protectionReason()` from 001).
- Nothing closes before the first-run setup.
- Every closed tab goes to the restore list with reason `agent`. Like Close now and the setup, an
  agent close was asked for, so the badge does not count it. The popup labels it "Closed by an
  agent".
- Addresses lose query, fragment and credentials unless `--full-urls` is passed (R10).
- The setting "Let AI agents manage tabs" disconnects the bridge, and every request checks it again
  (`agentSettings()`), in case a request was already on its way.

**Rationale**: Any website sets its own title, so text meant for an AI can reach an agent through a
tab title. `AGENTS.md` tells agents to treat titles and URLs as data, but an agent may still be
misled. The refusals and the restore list limit the damage.

## R10. Addresses for agents

**Decision**: `agentUrl()` in `worker/agent-view.js` parses the address and rebuilds it from `href` without
`search`, `hash`, `username` and `password`. `data:` and `blob:` addresses become their scheme
followed by an ellipsis. Addresses over 500 characters are cut, and titles over 300 (`truncateTitle()`).
An address that does not parse is cut at the first `?` or `#`. A `view-source:` address gets the
same rules for the address inside it: the URL parser reads everything after `view-source:` as one
opaque path, so `username` and `password` stayed empty and the credentials, or a `data:` page's
content, stayed in `href` (T050). Checked in Chromium 159.0.8154.6: a tab on
`view-source:http://user:pw@cred.test/x?q=1&token=…#frag` reports that `url` without the fragment
and the title `view-source:cred.test/x?q=1&token=…`; agents now get `view-source:http://cred.test/x`
for both, and `view-source:data:…` for a `view-source:data:` tab.

**History**: In 1.3.0 the address was built from `origin` and `pathname`. For addresses without an
origin, such as `file:///path`, that gave `file:/path`. Since the Unreleased fix, the address is
built from `href`, which keeps it whole, so the credentials are now removed explicitly.

**Rationale**: The part after `?` or `#` often holds tokens or session IDs, and the agent sends what
it gets to its AI provider.

**Limit**: `closed <words>` (`closed` in `worker/agent-requests.js`) matches the words against the
stored full title and address, also without `--full-urls`. Without that flag the agent does not
get the query, fragment or credentials, but the `matching` count and the entries returned tell it whether they
contain a word it guessed (and so do the parts of a title that R15 cuts). The maintainer chose on
2026-12-19 to record this as a known limit in `SECURITY.md` and keep the behaviour.

## R11. Request types are looked up as own properties

**Decision**: `ownHandler()` looks a handler up with `Object.hasOwn`, for the bridge and for the
extension's own messages. A request named after an inherited property (`constructor`, `toString`,
`__proto__`, `hasOwnProperty`) gets `Unknown request "<type>"` instead of reaching a function.

**Checked by**: `tests/agent.spec.mjs`, "the bridge answers only its own request types, not
inherited names like "constructor"".

## R12. When the worker connects

**Decision**: The worker connects when it starts, after every 30-minute alarm, on a tab switch when
it is not connected and the last attempt is at least a minute ago, when `settings` change in
`chrome.storage.sync`, and when the settings page opens or gets focus (message `connectBridge`).

**Finding**: Without the host installed, `connectNative` fails at once with "Specified native
messaging host not found."; the state becomes `not-installed`, and the settings page shows the
setup command. Any other disconnect becomes `error`, with the host's `hostError` text if there was
one.

**Rationale**: The settings page check makes the state turn "Connected" right after
`yarn agent:install`, when the user comes back from the terminal.

## R13. The CLI

**Decision**: `agent/tabs.mjs` sends one request with `id: 1`, prints the `result` as JSON with one
line per object in lists, and exits: 0 done; 1 refused, failed, or no answer within 15 seconds; 2
not reachable (`ENOENT`, `ECONNREFUSED`, `ENOTSOCK`, or the connection closed before an answer); 64
usage errors. Tab IDs may be given separated by spaces or commas and must be numbers.

**Rationale**: JSON keeps the output easy for agents to read, and one line per tab keeps long lists
compact. Exit code 2 lets an agent tell "not set up or not running" apart from a refusal; `AGENTS.md`
tells agents not to work around it.

**Finding (bug `cli-output-truncated`)**: on macOS, Node.js writes to a pipe asynchronously, and
`process.exit()` drops what has not drained yet. Agents read the CLI through a pipe, so an answer
printed right before `process.exit(0)` arrived cut off after 65,536 bytes (Node.js 22, a `closed`
answer of 181,837 bytes, 3 of 3 runs); Linux pipes are synchronous and were not affected. The CLI
now sets `process.exitCode` after an answer and lets Node.js exit once the output has drained; a
reader that closes the pipe early (`| head`) ends it quietly. Error messages still use
`process.exit()`: they are a few hundred bytes and fit into the pipe at once.

## R14. The host keeps its own request IDs

**Decision**: The host gives every socket request its own ID before it relays it, and maps the
answer back to the client's socket and the client's ID. A request without an ID is answered with
`id: null`.

**Rationale**: Several CLI processes can be connected at once, each using `id: 1`.

## R15. A title can be the address

**Finding**: Chromium titles a page without `<title>` with its address as it displays it: host,
path, query and fragment, without the scheme, `user:password@` and `www.`. Percent-encoded spaces
and non-ASCII characters come decoded; reserved ones such as `%26` stay encoded. Examples:
`notitle.test/doc?untitled=1&token=secret#frag`, and for
`http://www.space.test/a?q=a%20b&x=%26amp#f%20g` the title `space.test/a?q=a b&x=%26amp#f g`.
A file has no host: its title is the file name with the query and fragment, decoded the same way
(`untitled.html?q=a b&x=%26amp&token=…`). Titles over 4,096 characters are cut in the middle
(`NavigationEntryImpl::GetTitleForDisplay`), so a long one keeps only the start and the end of the
query. Checked with Playwright 1.65.1 and its bundled Chromium 159.0.8154.6; `tests/agent.spec.mjs`
repeats each form.
Before the fix, agents got such a title, or the full address for a tab with no title, unchanged,
so the query reached them although the `url` field left it out.

**Decision**: `agentTabTitle()` in `extension/worker/agent-view.js` gives a missing title, or one that
`titleIsAddress()` recognizes, as `agentUrl()` gives the address. Title and address are compared
with every percent-escape decoded (`decodeEscapes()`), because Chromium decodes some and not others.
A title counts as the address when the address has a query or fragment and the title is the URL,
starts with the host (with or without `www.`), contains the query, the fragment, one of the query's
`key=value` pairs or its start (`?key=`), or ends with the address's last 12 characters (a cut
title); for `data:` and `blob:` when it starts with the scheme. With `--full-urls` the title stays as it is. The restore list keeps the
full title for the popup. A real title that starts with the site's own host or quotes a
`key=value` pair of its own query loses it to the address, which costs a little information and
leaks nothing. Matching the displayed form exactly was tried first and missed the file and the
cut forms (T038, T039).

**Later findings** (same browser): a page without `<title>` that removes its token from the
address with `history.replaceState`, as login callbacks do, keeps the old address as its title
while `url` loses it. An address with right-to-left letters is displayed wrapped in direction marks
(U+202A … U+202C). Both got past the comparison with the current address (T040, T041).

**Second rule**: `cutAddressTail()` does not need the current address. After removing direction
marks, a title with no space before its first `?` or `#` and a `.` or `/` in that part starts like
an address, and is cut before the `?` or `#`. Real titles such as "What is a tab? Docs", "C# and F#
guide" or "Q&A #12" stay as they are; the test checks these.

`titleIsAddress()` compares a `view-source:` title and address without that prefix, so the rules
above apply to the address inside (T050). It removes the direction marks before every check: in
Chromium 159.0.8154.6 an untitled `data:text/html,<p>%D7%A9 …</p>` page is titled
`\u202adata:text/html,<p>ש …</p>\u202c` (also behind `view-source:`), which the `data:` check used to
miss, so the page's content reached agents (T051).

**Third rule** (T043): a title that does not start like an address is still cut before the first
`?` or `#` whose word, up to the next space, holds a `=`. Checked in Chromium 159.0.8154.6: untitled
pages that removed their query with `history.replaceState` kept it in titles the first two rules
missed: `space.test/call back?untitled&strip&code=<token>` (a `%20` in the path is shown as a
space), `bücher.test/a b?…&code=<token>` (an internationalized host is shown in Unicode), and
`my report.html?token=<token>` (a file name with a space). A file without a `.` in its name
(`README?token=…`) was shown as plain text, ran no script and kept its query in the address, where
the first comparison catches it; the rule covers it too. The maintainer chose this rule on 2026-12-19,
knowing that a real title that quotes such a word ("Parse ?a=1 in JS") loses it. A title that is
nothing but such a word becomes the address as agents get it.

**Limit**: a removed query or fragment without a `=` (`?opaque`, `#section`) after a space in the
path, or on a host shown in Unicode, still reaches agents through the title. So does a removed
query with a space before its first `=` after such a path (`space.test/call back?x y&code=<token>`:
the word after `?` is `?x`). The maintainer chose on 2026-12-19 to record this form as a limit rather
than widen the rule, since it needs a page without a title, a space in the path and a space in the
query at once, and a wider rule would cut more real titles.

**Alternatives considered**: storing an empty title for untitled tabs and filling it in on display
(changes the stored restore entries and the popup, and does not cover a live tab's own title);
stripping anything after any `?` or `#` from every title (would change many more real titles, such
as "What is a tab? Docs"); recording these forms as known limits without a code change (rejected
by the maintainer: it keeps a token leak).

## Not tested

- Whether a self-reload during a host start leaves an orphaned host (R7).
