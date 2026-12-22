# Bug Fix: Three texts say less or other than the code does

- **Slug**: wording-mismatches
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

The texts now match the code: both causes of exit code 2, the full list of what agents' addresses
leave out, and a changelog line without a credentials fix that 1.3.0 did not need. No code
behavior changed.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `AGENTS.md` | modified | Exit code 2 also means the bridge closed the connection before answering; agents try once more before telling the user what to check. |
| `agent/tabs.mjs` | modified | Usage text only: "2 Tab Sweeper not reachable or the connection closed before an answer". |
| `specs/003-agent-bridge/spec.md` | modified | FR-024 names the closed connection as the second exit-2 case, as `contracts/cli.md` already does. |
| `extension/options.html` | modified | Settings card: "without the part after `?` or `#`, and without user names and passwords". |
| `CHANGELOG.md` | modified | The `file:/path` entry no longer claims that agent URLs "now also" leave out `user:password@`. |

## Diff Highlights (optional)

```text
AGENTS.md: Output is JSON. Exit code 2 means Tab Sweeper is not reachable, or the bridge closed the
  connection before answering (Chrome quit, or the extension reloaded). Try once more. If it stays, ...
options.html: (without the part after <code>?</code> or <code>#</code>, and without user names and passwords).
```

## Tests Added or Updated

- None, as the assessment says: no behavior changed. Both exit-2 cases are in
  `contracts/cli.md`; the URL stripping is covered by `tests/closing.spec.mjs` ("agent URLs leave
  out query, fragment and credentials") and `tests/agent.spec.mjs`.

## Local Verification

- `yarn lint` → clean.
- `yarn test` → first run 38 passed, 1 failed (`tests/ui.spec.mjs:3`, "first run: setup opens,
  previews what would close, and closes only the checked tabs"), while another project's
  Playwright end-to-end run was loading the machine. That test passed 8 of 8 with
  `--repeat-each=8 --retries=0`, and two more full runs passed 39 of 39. The setup page does not
  show the agent card, so the text change cannot affect it.
- `node agent/tabs.mjs --help` → the usage text shows the new exit-code line.

## Deviations from Assessment

- None.

## Follow-ups

- Users see the new settings card text after the next `yarn release`.
- The code review cleanup, done in parallel, edits `CHANGELOG.md` a few lines away from the changed entry; its
  merge may need a trivial manual resolution there.
- The `tests/ui.spec.mjs:3` failure under load suggests a timing assumption in that test. It did
  not reproduce in 8 isolated runs; watch for it in CI.
