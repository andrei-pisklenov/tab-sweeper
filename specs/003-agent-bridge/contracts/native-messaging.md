# Contract: Native messaging (host ↔ extension)

Chrome starts `agent/host.mjs` (through the launcher) when the service worker calls
`chrome.runtime.connectNative('tab_sweeper.bridge')`, and connects the port to the host's stdin and
stdout.

## Registration

Chrome starts the host only if a host manifest named `tab_sweeper.bridge.json` in the browser's
`NativeMessagingHosts` folder lists `chrome-extension://<extension ID>/` in `allowed_origins`.
See `install.md` and `../data-model.md`.

## Framing

Each message is a 32-bit length in native byte order (little-endian on the supported platforms),
followed by that many bytes of UTF-8 JSON. A frame that is not JSON is dropped
(`readNative()` and `encodeNative()` in `agent/common.mjs`).

## Host → extension

| Message | When |
|---------|------|
| `{"type": "hello", "socket": "<path>", "pid": <number>}` | The host has bound the socket. The worker sets the bridge state to `connected` with the path as detail. |
| `{"type": "hostError", "error": "<text>"}` | The host could not start, for example because another bridge serves the socket, or because the socket path names a file that is not a socket. The host exits with 1 about 100 ms later; the worker shows the text as the `error` detail. |
| `{"id": <host ID>, "request": {"type": "...", ...}}` | A request from a socket client, with the host's own ID. |

## Extension → host

```json
{"id": 7, "ok": true, "result": {}}
{"id": 7, "ok": false, "error": "..."}
```

The worker answers every request that has an `id` and a `request`. It runs the handler through the
same serialized queue as its other storage work, so requests never interleave with a check.

## Lifecycle

- The worker waits for `hello`, `hostError` or a disconnect, at most 5 seconds, before another
  connection attempt may disconnect the port (research R7).
- The worker disconnects the port when agent access is turned off. Chrome also closes it on a
  reload or when Chrome quits. The host sees stdin end and exits with 0, leaving the socket file.
- A disconnect with a message containing "not found" ("Specified native messaging host not
  found.") means the host is not registered: state `not-installed`.
