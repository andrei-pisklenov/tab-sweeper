# Bug Assessment: The agent CLI cuts its answer off at 64 KiB when its output goes to a pipe

- **Slug**: cli-output-truncated
- **Created**: 2026-12-19
- **Source**: pasted text (found in the pre-publication code review)
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

> `node agent/tabs.mjs` (the agent CLI) writes its JSON answer with
> `process.stdout.write(format(response.result) + '\n')` and calls `process.exit(0)` right after.
> On macOS, writes to a pipe are asynchronous in Node.js, so process.exit() drops everything beyond
> the pipe buffer: a test script that writes 261,791 bytes and then calls process.exit(0) delivers
> exactly 65,536 bytes to `| wc -c` (3 of 3 runs, also with a slow reader). AI agents run the CLI
> through a pipe, so `list`, `list --full-urls` or `closed --limit 200` with a few hundred tabs or
> restore entries returns cut-off, unparseable JSON. Expected: the whole answer arrives, and the
> exit codes stay 0 done, 1 refused/failed, 2 not reachable, 64 usage
> (specs/003-agent-bridge/contracts/cli.md).

## Symptom

When the CLI's output goes to a pipe on macOS, at most 65,536 bytes arrive; the rest of the JSON is
lost and the reader cannot parse it. Expected: the whole answer arrives, whatever its size.

## Reproduction

1. Serve a bridge socket that answers `closed` with 200 entries of about 900 bytes each (a fake
   bridge in Node.js, no Chrome needed; the real bridge does the same with 200 restore entries).
2. `node agent/tabs.mjs --socket <socket> closed --limit 200 | wc -c` prints `65536` (3 of 3
   runs, Node.js 22, macOS).
3. The same command redirected to a file writes all 181,837 bytes, and piping it into
   `JSON.parse` fails with "Unterminated string in JSON at position 65536".

Linux pipes are synchronous in Node.js, so Linux is not affected; macOS is, and it is where the
bridge is used most.

## Suspected Code Paths

- `agent/tabs.mjs`, the `readLines` callback at the end — writes the answer, then calls
  `process.exit(0)` before the asynchronous pipe write has drained.
- `agent/tabs.mjs:fail()` — same pattern for stderr, but its messages are a few hundred bytes,
  far below the pipe buffer, so they arrive in the first write.

## Root Cause Hypothesis

Node.js documents that `process.exit()` ends the process "as quickly as possible even if there are
still asynchronous operations pending", including writes to `process.stdout`, and that writes to
pipes are asynchronous on macOS. The kernel takes the first 64 KiB (the pipe buffer), libuv queues
the rest, and `process.exit(0)` discards the queue. Confidence: high (reproduced with the real CLI).

## Proposed Remediation

**Preferred**: let the process end on its own once the answer is written. On the answer, stop the
timeout, remove the connection's `close` handler (it reports "closed the connection before
answering"), close the connection, set `process.exitCode = 0`, and write the output; Node.js exits
when the write has drained and nothing else is pending. The exit codes do not change.

**Alternatives**:
- `process.stdout.write(text, () => process.exit(0))`: also waits for the write, but keeps the
  forced exit and still needs the `close` handler and the timer handled.
- Making stdout blocking (`process.stdout._handle.setBlocking(true)`): relies on an internal API.

**Files likely to change**:
- `agent/tabs.mjs`
- `tests/agent.spec.mjs`

**Tests to add or update**:
- A test that runs the CLI through a pipe (as `tabsCli` does) against a bridge whose answer is
  far larger than 64 KiB, and expects JSON that parses with every entry. A fake bridge socket
  served by the test needs no Chrome and runs in a second.

## Risks & Considerations

- The process must still exit: the socket to the bridge has to be closed, and the timeout cleared,
  or Node.js waits for them.
- Error paths (`fail()`) keep `process.exit()`: their messages are short, and `fail()` is called
  in the middle of the argument parsing, where the code relies on it not returning.

## Open Questions

- None.
