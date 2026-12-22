# Contract: `scripts/agent-install.mjs`

Registers the bridge with the browser (`yarn agent:install`) or removes it
(`yarn agent:uninstall`, which passes `--uninstall`). Extra options go after `--`, for example
`yarn agent:install -- --browser brave`.

| Option | Default | Effect |
|--------|---------|--------|
| `--browser chrome\|chromium\|brave\|edge` | `chrome` | Which browser's `NativeMessagingHosts` folder to use (research R4) |
| `--uninstall` | off | Remove the host manifest and the launcher, then exit |
| `--dir <folder>` | the browser's folder | Use this `NativeMessagingHosts` folder instead (tests) |
| `--launcher <file>` | `agent/launcher.sh` | Where to write the launcher (tests) |
| `--socket <path>` | `~/.tab-sweeper/bridge.sock` | Socket for the host, exported in the launcher (tests) |

## Files written

- `<folder>/tab_sweeper.bridge.json`: the host manifest (see `../data-model.md`).
- The launcher, mode `0755`: `#!/bin/sh`, optionally `TAB_SWEEPER_SOCKET=...; export
  TAB_SWEEPER_SOCKET`, then `exec '<node that ran the script>' '<repo>/agent/host.mjs' "$@"`.

## Messages

- After installing: the two files, the socket path, that Tab Sweeper connects at the next tab
  switch (at most once a minute) or when its settings page opens, `node agent/tabs.mjs status` to
  try, and to run the install again after removing or upgrading that node.
- After removing: the removed files, or "Nothing to remove.", and that the settings page will show
  "Not set up".
- On a system other than macOS and Linux, without `--dir`: an error that Windows needs a registry
  entry and is not supported yet. An unknown `--browser`: an error listing the known ones.

The tests always pass `--dir`, `--launcher` and `--socket`, so they never write to the user's
browser profile.
