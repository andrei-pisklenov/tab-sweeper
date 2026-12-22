# Bug Assessment: The bridge host deletes a file that is not a socket when it sits at the socket path

- **Slug**: host-removes-non-socket
- **Created**: 2026-12-19
- **Source**: pasted text (found in the pre-publication code review)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> `agent/host.mjs` takes any file at the socket path that nobody answers on for a socket left over
> by an earlier host and removes it. A socket path that points at an existing regular file (a
> custom `TAB_SWEEPER_SOCKET`, or `yarn agent:install --socket`) deletes that file. The socket also
> gets mode `0600` only after it was created.

## Symptom

When the socket path names an existing regular file, the host deletes the file and serves the
socket in its place. Expected: the host refuses the path and leaves the file alone. Also, between
`listen()` and `chmod()` the socket briefly has the mode the process umask gives it.

## Reproduction

1. `echo "my notes" > <dir>/notes.txt`
2. `TAB_SWEEPER_SOCKET=<dir>/notes.txt node agent/host.mjs` (stdin kept open for 2 seconds).
3. The host sends `hello` with that path; `<dir>/notes.txt` is now a socket (`srw-------`), and
   the text file is gone.

## Suspected Code Paths

- `agent/host.mjs:start()` — on `EADDRINUSE` it calls `socketAlive()`; a regular file refuses the
  connection, so `fs.rmSync(SOCKET, { force: true })` removes it, whatever kind of file it is.
- `agent/host.mjs:start()` — `fs.chmodSync(SOCKET, 0o600)` runs after `listen()` has created the
  socket with the umask's mode.

## Root Cause Hypothesis

The stale-socket cleanup (research R8 in specs/003-agent-bridge) assumes that anything at the path
is a socket from an earlier host. Nothing checks the file type. Confidence: high (reproduced).

## Proposed Remediation

**Preferred**: before removing, check the path with `fs.lstatSync()`: remove it only if it is a
socket; otherwise fail with a `hostError` that names the path and says it is not a socket. Create
the socket with umask `0o177`, so it has mode `0600` from the start (keep the `chmod` as a second
step, harmless).

**Alternatives**:
- Refuse any socket path outside `~/.tab-sweeper`: breaks the tests and `--socket`, which exist on
  purpose (research R6).

**Files likely to change**:
- `agent/host.mjs`
- `tests/agent.spec.mjs`
- `specs/003-agent-bridge/research.md` (R8), `contracts/native-messaging.md` if the error text is
  listed there

**Tests to add or update**:
- The host started on a path with a regular file answers `hostError`, exits with 1, and the file
  keeps its content.

## Risks & Considerations

- Low impact: only a socket path the user set by hand can point at a regular file; the default
  path is in a folder the host creates for itself.
- The umask is process-wide; the host sets it only around `listen()` and creates no other files.

## Open Questions

- None.
