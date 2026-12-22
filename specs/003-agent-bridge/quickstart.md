# Quickstart: Validate the Agent Bridge

## Automated (headless, never touches your browser)

```bash
yarn lint
```

```bash
yarn test tests/agent.spec.mjs
```

The tests register the bridge inside each test profile, use a socket in the temp folder, and run
Chromium headless with `PATH=/usr/bin:/bin`. They cover:

| Test | Spec |
|------|------|
| `agent.spec.mjs`: agents list, close, keep and restore tabs through the CLI | US1, US2, US3; FR-002, FR-003, FR-010 to FR-012, FR-014 to FR-020, FR-023 |
| `agent.spec.mjs`: agent access: the settings page shows the state, and turning it off cuts agents off | US4; FR-004, FR-005, FR-007, FR-009, FR-024 (exit code 2) |
| `agent.spec.mjs`: an untitled tab shows its address as title, and agents get that title without query, fragment and credentials | FR-013 (titles; R15) |
| `agent.spec.mjs`: the bridge answers only its own request types, not inherited names like "constructor" | FR-022 |
| `agent.spec.mjs`: without the host installed, the settings page says how to set it up, and connects once it is | US4 scenarios 1 and 2; FR-005, FR-006 (settings page opened) |
| `agent.spec.mjs`: the host serves the default socket in a private folder | FR-002, FR-008 |
| `agent.spec.mjs`: the host leaves a file that is not a socket alone and says why | FR-008, FR-009 (bug `host-removes-non-socket`) |
| `agent.spec.mjs`: the CLI prints an answer larger than a pipe buffer in full | FR-024 (bug `cli-output-truncated`) |
| `agent.spec.mjs`: the CLI prints the usage for --help and -h, and names both there | FR-010 (bug `cli-usage-missing-help`) |
| `agent.spec.mjs`: agent URLs leave out query, fragment and credentials | FR-013 (addresses) |

The requirements without an automated test are listed in plan.md, Complexity Tracking.

## By hand (your own Chrome)

This changes your browser profile: it writes the host manifest into Chrome's
`NativeMessagingHosts` folder. Only do it on purpose.

1. Load Tab Sweeper from `release/extension` and finish the setup.
2. Register the bridge once:

   ```bash
   yarn agent:install
   ```

3. Open Tab Sweeper's settings. The card **Let AI agents manage tabs** says "Connected".
4. Ask for the status and the tab list:

   ```bash
   node agent/tabs.mjs status
   ```

   ```bash
   node agent/tabs.mjs list
   ```

   Check that addresses come without the part after `?` or `#`, and that pinned and active tabs
   are `kept`.
5. Turn the setting off and click **Save changes**. The card says "Off", and
   `node agent/tabs.mjs status` exits with 2 ("not reachable"). Turn it on again.
6. To remove the bridge:

   ```bash
   yarn agent:uninstall
   ```

   The card then says the bridge is not set up on this computer.
