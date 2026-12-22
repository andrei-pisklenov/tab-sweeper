# Bug Fix: The bridge host deletes a file that is not a socket when it sits at the socket path

- **Slug**: host-removes-non-socket
- **Fixed**: 2026-12-19
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

`agent/host.mjs` now removes a leftover file at the socket path only when `lstat` says it is a
socket; any other file stays, and the host gives up with a `hostError` that names the path. The
socket is created with umask `0o177`, so it has mode `0600` from the start.

## Changes

| File | Change | Notes |
|------|--------|-------|
| `agent/host.mjs` | modified | `removeStaleSocket()` checks the file type before removing; `listen()` sets umask `0o177` around `server.listen()` and restores it. |
| `tests/agent.spec.mjs` | added test, modified | New test for a regular file at the socket path; the frame reading of "the host serves the default socket in a private folder" moved into a `firstFrame()` helper that both tests use. |
| `specs/003-agent-bridge/research.md` | modified | R8: only a socket is removed; the umask. |
| `specs/003-agent-bridge/contracts/native-messaging.md` | modified | `hostError` names the new cause. |
| `CHANGELOG.md` | modified | `Unreleased` → Fixed. |

## Diff Highlights (optional)

```js
function removeStaleSocket() {
  let stat;
  try {
    stat = fs.lstatSync(SOCKET);
  } catch (error) {
    if (error.code === 'ENOENT') return; // Another host removed it already.
    throw error;
  }
  if (!stat.isSocket()) throw new Error(`${SOCKET} exists and is not a socket. Choose another socket path.`);
  fs.rmSync(SOCKET, { force: true });
}
```

## Tests Added or Updated

- `tests/agent.spec.mjs` › "the host leaves a file that is not a socket alone and says why" — a
  regular file at the socket path: the host answers `hostError` with the message, exits with 1,
  and the file keeps its content.
- `tests/agent.spec.mjs` › "the host serves the default socket in a private folder" — unchanged
  checks (folder `0700`, socket `0600`), now reading its first frame through `firstFrame()`.

## Local Verification

- Commands run:
  - New test without the `host.mjs` change → failed (the host answered `hello` and took the path).
  - New test with the change → passed; `yarn playwright test tests/agent.spec.mjs
    tests/release.spec.mjs` → all bridge and release tests pass.
  - `yarn lint` → clean.
- Manual checks (scratchpad folder, never the real `~/.tab-sweeper`):
  - Reproduction from the assessment → `hostError` "… notes.txt exists and is not a socket.
    Choose another socket path.", and `notes.txt` still holds "my notes".
  - With `umask 000` in the shell, a new socket is `srw-------` while the host runs.

## Deviations from Assessment

- The first version of the test kept its file under `test-results/`. That path is longer than a
  Unix socket path may be (about 104 bytes), and the host bound a shortened path, so the test did
  not exercise the bug. The file now lives in the temp folder, as the other bridge tests' sockets do.
- `tests/agent.spec.mjs` got a `firstFrame()` helper instead of a second copy of the frame-reading
  code.

## Follow-ups

- None.
