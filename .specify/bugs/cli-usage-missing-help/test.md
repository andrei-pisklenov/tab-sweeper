# Bug Verification: The CLI usage does not list --help

- **Slug**: cli-usage-missing-help
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The reproduction from the assessment no longer reproduces: `--help` and `-h` print a usage that
names `--help, -h`, and exit with 0. The new test passes, the full suite passes, lint is clean.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction (post-fix) | `node agent/tabs.mjs --help`, then `node agent/tabs.mjs -h \| grep -c -- '--help, -h'` | pass | "Options:" now has three lines; the count is 1 (was 0); both exit with 0 |
| Usage matches the contract | `contracts/cli.md` lines 6-20 vs. the usage | pass | Both list `status`, `list`, `close`, `keep`, `closed`, `restore`, `--full-urls`, `--socket`, `--help, -h` |
| New / updated tests | `yarn playwright test tests/agent.spec.mjs -g "usage" --retries=0` | pass | 2 passed: the new `--help`/`-h` test and the usage-after-errors test |
| New test catches the bug | The test's line check against the unfixed CLI (copy of `HEAD:agent/tabs.mjs`) | pass | before the fix `false`, after `true` |
| Regression suite | `yarn test` | pass | 50 passed (30.1 s), headless; no test browser left running |
| Lint / type-check | `yarn lint` | pass | exit 0 |

## Output Excerpts

```text
Options:
  --full-urls      include query strings and fragments (left out by default: they often hold tokens)
  --socket <path>  bridge socket (default: ~/.tab-sweeper/bridge.sock, or TAB_SWEEPER_SOCKET)
  --help, -h       print this usage and exit
```

```text
  50 passed (30.1s)
yarn test exit=0
```

## Residual Risks

- None known. The change is one line of usage text; the CLI's JSON output and exit codes are
  unchanged.

## Recommendation

Close the bug — verified end-to-end.
