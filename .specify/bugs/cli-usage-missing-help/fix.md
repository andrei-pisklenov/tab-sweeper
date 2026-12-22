# Bug Fix: The CLI usage does not list --help

- **Slug**: cli-usage-missing-help
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

The usage of `agent/tabs.mjs` now names `--help, -h` under "Options:", as the CLI contract does.
A new headless test runs both flags and checks the exit code, the output and that line, so FR-010
`--help` is no longer an untested requirement in plan 003.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `agent/tabs.mjs` | modified | `USAGE`: new line `--help, -h       print this usage and exit`, aligned with the other options |
| `tests/agent.spec.mjs` | added test | "the CLI prints the usage for --help and -h, and names both there" |
| `specs/003-agent-bridge/plan.md` | modified | Complexity Tracking: removed "FR-010: `--help`." from the untested requirements |
| `specs/003-agent-bridge/quickstart.md` | modified | Test table: a row for the new test (FR-010) |
| `specs/003-agent-bridge/tasks.md` | modified | T057 (appended by a `/speckit-converge` run on 2026-12-19, same gap) marked done |
| `CHANGELOG.md` | modified | Unreleased, Fixed: one line, as the constitution asks for a user-visible change |

## Diff Highlights (optional)

```text
 Options:
   --full-urls      include query strings and fragments (left out by default: they often hold tokens)
   --socket <path>  bridge socket (default: ~/.tab-sweeper/bridge.sock, or TAB_SWEEPER_SOCKET)
+  --help, -h       print this usage and exit
```

## Tests Added or Updated

- `tests/agent.spec.mjs` "the CLI prints the usage for --help and -h, and names both there" — for
  `--help` and for `-h`: exit code 0, empty stderr, the usage on stdout, and the line
  `  --help, -h       print this usage and exit` in it. No socket and no browser are needed: the
  CLI exits before it connects.

## Local Verification

- `yarn playwright test tests/agent.spec.mjs -g "usage" --retries=0` → 2 passed (the new test and
  "the CLI prints the usage after every usage error").
- The new test's line check against the usage before and after the fix (a copy of the unfixed
  `agent/tabs.mjs` run with `-h`): before `false`, after `true`.
- `yarn lint` → exit 0.

## Deviations from Assessment

- `CHANGELOG.md` and `specs/003-agent-bridge/quickstart.md` were not in the assessment's file
  list. The usage text is user-visible, and the constitution's Development Workflow asks for an
  `Unreleased` line with such a change. The quickstart maps each test to the requirements it
  covers.

## Follow-ups

- None.
