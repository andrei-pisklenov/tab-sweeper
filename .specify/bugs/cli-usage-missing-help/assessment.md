# Bug Assessment: The CLI usage does not list --help

- **Slug**: cli-usage-missing-help
- **Created**: 2026-12-19
- **Source**: pasted text (found while reviewing the adoption of Spec Kit)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> The usage text of agent/tabs.mjs (USAGE, lines 8-24) does not list '--help, -h', which
> specs/003-agent-bridge/contracts/cli.md:19 does ('--help, -h  print the usage and exit with 0').
> The flag works (parse() sets flags.help, the CLI prints USAGE and exits 0), but a user who reads
> the usage cannot learn that it exists. Plan 003 Complexity Tracking also lists FR-010 '--help' as
> untested.

## Symptom

`node agent/tabs.mjs --help` prints the usage and exits with 0, as the contract says, but the
"Options:" part of that usage names only `--full-urls` and `--socket <path>`. The contract
(`contracts/cli.md`) lists a third option, `--help, -h  print the usage and exit with 0`. A reader
of the usage, an agent or a person, does not learn that `--help` and `-h` exist.

## Reproduction

1. Run `node agent/tabs.mjs --help`. It exits with 0 and prints the usage.
2. Run `node agent/tabs.mjs -h | grep -c -- '--help'`. It prints `0`: no line names the flag.
3. Compare `specs/003-agent-bridge/contracts/cli.md` lines 6-20, which list `--help, -h`.

Reproduced on 2026-12-19, before the fix.

## Suspected Code Paths

- `agent/tabs.mjs:8-24` (`USAGE`) — the "Options:" block has two lines; the `--help, -h` line
  of the contract is missing.
- `agent/tabs.mjs:38` (`parse()`) — accepts `--help` and `-h` and sets `flags.help`; correct.
- `agent/tabs.mjs:98-101` — prints `USAGE` and exits with 0 when `flags.help` is set; correct.
- `tests/agent.spec.mjs` "the CLI prints the usage after every usage error" — checks the usage
  after errors, but no test runs `--help` or `-h`.
- `specs/003-agent-bridge/plan.md:144` (Complexity Tracking) — lists "FR-010: `--help`." as a
  requirement without an automated test.

## Root Cause Hypothesis

The usage text and the contract were written separately; the contract got a line for `--help`,
the usage text did not, and no test compares them or runs `--help`. Confidence: high (the code is
three lines, the gap is visible in the output).

## Proposed Remediation

**Preferred**: add one line to the "Options:" block of `USAGE` in `agent/tabs.mjs`, aligned with
the other two: `--help, -h       print this usage and exit`. The wording follows the contract; the
exit code is already in the last paragraph of the usage ("0 done"). Add a headless test in
`tests/agent.spec.mjs` that runs the CLI with `--help` and with `-h` (no socket needed: the CLI
exits before it connects), and expects exit code 0, the usage on stdout, nothing on stderr, and
the `--help, -h` line in the usage. Then FR-010 `--help` has a test: remove it from plan 003
Complexity Tracking.

**Alternatives**:
- Change only the contract (drop the `--help` line there): the flag would still exist and stay
  hidden from the usage. Rejected: FR-010 requires `--help`, and the usage is where users look.

**Files likely to change**:
- `agent/tabs.mjs`
- `tests/agent.spec.mjs`
- `specs/003-agent-bridge/plan.md` (Complexity Tracking: FR-010 line)

**Tests to add or update**:
- `tests/agent.spec.mjs`: "the CLI prints the usage for --help and -h" — exit 0, usage on stdout,
  empty stderr, the `--help, -h` line present.

## Risks & Considerations

- None for behaviour: only the usage text changes. Agents that parse the usage do not exist; the
  CLI's JSON output is unchanged.
- The line must fit the alignment of the other options (17 characters before the description).

## Open Questions

- None.
