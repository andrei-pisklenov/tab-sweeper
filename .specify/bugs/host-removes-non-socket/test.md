# Bug Verification: The bridge host deletes a file that is not a socket when it sits at the socket path

- **Slug**: host-removes-non-socket
- **Tested**: 2026-12-19
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The reproduction from the assessment no longer reproduces: the regular file stays and the host
refuses the path with a clear error. A real leftover socket is still replaced, as research R8
requires. Lint and the whole suite pass.

## Checks Performed

| Check | Command / Action | Result | Notes |
|-------|------------------|--------|-------|
| Reproduction (post-fix) | `echo "my notes" > notes.txt`, then `TAB_SWEEPER_SOCKET=<dir>/notes.txt node agent/host.mjs` (scratchpad folder) | pass | `hostError` "… notes.txt exists and is not a socket. Choose another socket path.", exit 1, file still holds "my notes" |
| Stale socket still replaced | A socket left behind by a process that exited, then the host on that path | pass | The host answers `hello` on it |
| Socket mode from the start | `umask 000`, then a host on a new path, run once with the `chmodSync` after `listen()` taken out | pass | `srw-------`: the umask alone gives mode 0600 |
| New test | `yarn playwright test tests/agent.spec.mjs -g "not a socket"` | pass | Failed before the fix (the host answered `hello` and took the path) |
| Regression suite | `yarn test` | pass | 42 passed |
| Lint | `yarn lint` | pass | clean |

## Output Excerpts

```text
{"type":"hostError","error":".../hostrepro/notes.txt exists and is not a socket. Choose another socket path."} exit=1
my notes
--- stale socket:
{"type":"hello","socket":"<test folder>/stale.sock",...}
  42 passed (24.9s)
```

## Residual Risks

- Checked on macOS only; CI runs the new test on Linux too. `lstat().isSocket()` and the umask
  behave the same on both.

## Recommendation

Close the bug — verified with the reproduction from the assessment and a regression test.
