# Bug Assessment: Three texts say less or other than the code does

- **Slug**: wording-mismatches
- **Created**: 2026-12-19
- **Source**: pasted text (findings of `/speckit-analyze` and `/speckit-converge` on specs 001-003)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> Three places where the wording does not match the code. 1) AGENTS.md says exit code 2 of
> agent/tabs.mjs means Tab Sweeper is not reachable, but the CLI also exits with 2 when the bridge
> closes the connection before answering (Chrome quits or the extension reloads). 2) The settings
> page card 'Let AI agents manage tabs' (extension/options.html) says agents get addresses without
> the part after '?', but the extension also drops the fragment and user:password@. 3) CHANGELOG.md
> Unreleased says agent URLs 'now also leave out user:password@', but 1.3.0 built agent URLs from
> origin and pathname, so credentials never reached agents; the real 1.3.0 bug was file: URLs as
> file:/path.

A fourth finding from the same reviews, the comment about Enter in `extension/options.js`, is not
part of this report: the code review cleanup, done in parallel, already rewrites that comment (research R6).

## Symptom

An agent that gets exit code 2 after Chrome quit or the extension reloaded is told to check the
setup, although retrying would do. The settings card tells users that agents get less stripped
than they do. The changelog claims a credentials fix that 1.3.0 did not need.

## Reproduction

1. Exit code 2: run `node agent/tabs.mjs status` while the extension reloads; the CLI prints "The
   Tab Sweeper bridge closed the connection before answering ... Try again." and exits with 2.
   Read AGENTS.md: it explains exit code 2 only as "not reachable".
2. Settings card: open Tab Sweeper's settings page and read the "Let AI agents manage tabs" card:
   "(without the part after ?)". Compare `agentUrl()` in `extension/core.js`, which also clears the
   fragment and `user:password@`.
3. Changelog: `agentUrl()` in `extension/core.js` of version 1.3.0 built agent URLs from
   `u.origin + u.pathname`. `origin` never contains `user:password@`; `file:` URLs have origin
   `null` and became `file:` + pathname, `file:/path`.

## Suspected Code Paths

- `AGENTS.md:21` — "Exit code 2 means Tab Sweeper is not reachable", no mention of a closed
  connection.
- `agent/tabs.mjs:118` — `client.on('close', () => fail(2, 'The Tab Sweeper bridge closed the
  connection before answering ...'))`: the second exit-2 case.
- `agent/tabs.mjs:23` — the usage text: "2 Tab Sweeper not reachable", same gap.
- `specs/003-agent-bridge/spec.md` FR-024 — "2 when Tab Sweeper is not reachable"; the contract
  `contracts/cli.md` already lists both exit-2 rows.
- `extension/options.html:103` — "(without the part after `?`)".
- `extension/core.js:149` `agentUrl()` — clears `search`, `hash`, `username` and `password`.
- `CHANGELOG.md:23-24` — "URLs for agents now also leave out `user:password@`."

## Root Cause Hypothesis

The texts were written for an earlier state of the code (confidence: high). The exit-2 case for a
closed connection was added to the CLI without updating AGENTS.md, FR-024 and the usage line. The
settings card predates the fragment and credentials rules that README.md (line 132) and SECURITY.md
already describe. The changelog line describes the switch from `origin` to `href` in `agentUrl()`
as a credentials fix, while it only had to keep `user:password@` out of the new `href`-based form.

## Proposed Remediation

**Preferred**: change the texts, not the code.

- AGENTS.md: exit code 2 means Tab Sweeper is not reachable, or the bridge closed the connection
  before answering (Chrome quit or the extension reloaded); retry once, and only if it stays,
  tell the user what to check.
- `agent/tabs.mjs` usage line and spec 003 FR-024: "2 Tab Sweeper not reachable, or the
  connection closed before an answer".
- `extension/options.html`: "(without the part after `?` or `#`, and without user names and
  passwords)".
- CHANGELOG.md: "Agents got `file:` URLs as `file:/path` (missing `//`)." and drop the
  credentials sentence.

**Files likely to change**:

- `AGENTS.md`
- `agent/tabs.mjs` (usage text only)
- `extension/options.html`
- `CHANGELOG.md`
- `specs/003-agent-bridge/spec.md` (FR-024)

**Tests to add or update**: none. No behavior changes; the existing tests already cover both exit-2
cases of the contract and the URL stripping (`tests/closing.spec.mjs`, `tests/agent.spec.mjs`).
`yarn lint` and `yarn test` must still pass.

## Risks & Considerations

- The code review cleanup, done in parallel, edits `agent/tabs.mjs`, `CHANGELOG.md` and
  `specs/003-agent-bridge/spec.md` too. Its hunks are elsewhere in those files; the changelog
  hunk is a few lines away, so a merge may need a trivial manual resolution.
- `extension/options.html` is part of the extension: users see the new card text only after the
  next `yarn release`.

## Open Questions

- None.
