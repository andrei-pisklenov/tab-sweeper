# Bug Fix: The agent CLI cuts its answer off at 64 KiB when its output goes to a pipe

- **Slug**: cli-output-truncated
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

`agent/tabs.mjs` no longer calls `process.exit(0)` after printing an answer. It closes the bridge
connection, sets `process.exitCode = 0` and lets Node.js exit once the output has drained, so a
pipe gets the whole answer on macOS too.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `agent/tabs.mjs` | modified | On an answer: clear the timeout, remove the "closed before answering" handler, close the connection, set `exitCode`, write. A reader that closes the pipe early (EPIPE) ends the tool quietly. |
| `tests/agent.spec.mjs` | added test | A stand-in bridge socket answers with about 180 KB; the CLI's piped output must parse with all 200 entries. |
| `specs/003-agent-bridge/contracts/cli.md` | modified | Output section: the answer is written in full before the exit, also into a pipe; an early-closing reader ends the tool quietly. |
| `specs/003-agent-bridge/research.md` | modified | R13: the Node.js finding about asynchronous pipe writes on macOS and how the CLI handles it. |
| `CHANGELOG.md` | modified | `Unreleased` → Fixed. |

## Diff Highlights (optional)

```js
readLines(client, (line) => {
  clearTimeout(timer);
  client.off('close', closedEarly);
  client.destroy();
  // ...parse, fail(1, ...) on errors as before...
  process.exitCode = 0;
  process.stdout.write(format(response.result) + '\n');
});
```

## Tests Added or Updated

- `tests/agent.spec.mjs` › "the CLI prints an answer larger than a pipe buffer in full" — runs the
  CLI through a pipe (`tabsCli` uses `execFile`) against a stand-in bridge with a 181,837-byte
  answer; expects exit 0, more than 150,000 bytes and 200 parsed entries.

## Local Verification

- Commands run:
  - New test before the fix → failed, `Received: 65536` bytes.
  - `yarn playwright test tests/agent.spec.mjs` after the fix → 7 passed.
  - `yarn lint` → clean.
- Manual checks (against a stand-in bridge socket in the scratchpad, never the user's browser):
  - `node agent/tabs.mjs --socket <test socket> closed --limit 200 | wc -c` → 181,837 (3 of 3).
  - `... | head -c 100` → both sides exit 0, no stack trace.
  - Exit codes unchanged: no bridge on the socket → 2, unknown command → 64.

## Deviations from Assessment

- Added: a quiet exit when the reader closes the pipe early (`EPIPE`). With the forced
  `process.exit(0)` gone, the pending write would otherwise fail with an unhandled `EPIPE` error
  and print a stack trace (seen with `| head -c 100`).
- Also updated the contract and research (not listed as files to change in the assessment), since
  the constitution keeps findings about the platform in the feature's research.md.

## Follow-ups

- None.
