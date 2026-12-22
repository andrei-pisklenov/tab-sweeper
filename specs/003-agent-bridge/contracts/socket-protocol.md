# Contract: Socket protocol (CLI ↔ host)

`agent/host.mjs` serves a Unix socket; `agent/tabs.mjs`, or any program running as the user, talks
to it.

## Location and access

- Path: `~/.tab-sweeper/bridge.sock`, or the value of `TAB_SWEEPER_SOCKET` in the host's
  environment (the launcher exports it when `agent-install.mjs --socket` was used).
- The default folder is created with mode `0700` and set to `0700` at every start. The socket gets
  mode `0600` right after binding.
- The host serves while Chrome keeps the native port open. The socket file stays after the host
  exits; a connection to it then fails with `ECONNREFUSED`.

## Framing

UTF-8 text, one JSON object per line (`\n`), in both directions. Empty lines are ignored. A client
may send several requests on one connection; each answer carries the client's `id`, so the client
matches answers to requests by `id`.

## Request

```json
{"id": 1, "type": "list", "dueOnly": true, "fullUrls": false}
```

- `id`: any JSON value chosen by the client, echoed in the answer. Missing means `null`.
- `type` and the other fields: one of the requests in `cli.md`.

## Answer

```json
{"id": 1, "ok": true, "result": {"rule": {}, "now": "...", "tabs": []}}
{"id": 1, "ok": false, "error": "Agent access is off in the Tab Sweeper settings."}
```

A line that is not JSON gets, without an `id`:

```json
{"ok": false, "error": "Requests are one JSON object per line."}
```

A request whose `type` is not one of the extension's own request types gets
`{"id": ..., "ok": false, "error": "Unknown request \"<type>\""}`, including inherited names such
as `constructor` and `toString`.

## Relaying

The host gives each request its own ID (a counter), sends `{ id, request }` to the extension (see
`native-messaging.md`), and writes the answer back to the socket the request came from, with the
client's `id`. Answers for a client that disconnected are dropped. A request that gets no answer
stays unanswered; the CLI gives up after 15 seconds.
