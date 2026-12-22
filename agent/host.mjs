// Native messaging host. Chrome starts it when Tab Sweeper connects (chrome.runtime.connectNative)
// and talks to it over stdin/stdout. The host serves a Unix socket for the CLI (tabs.mjs): one JSON
// request per line in, one JSON response per line out, relayed to and from the extension.
//
// Chrome closes stdin when the extension disconnects (reload, agent access turned off, Chrome quit);
// the host then exits without removing the socket file, because the next host may already be
// serving it. A socket file nobody answers on is removed by the next host when it starts.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DEFAULT_SOCKET, encodeNative, readNative, readLines, socketPath } from './common.mjs';

const SOCKET = socketPath();
const DEFAULT_DIR = path.dirname(DEFAULT_SOCKET);
const BIND_ATTEMPTS = 20;
const BIND_RETRY_MS = 150;

const send = (message) => process.stdout.write(encodeNative(message));
const pending = new Map(); // host request id -> { client, clientId }
let nextId = 1;

readNative(process.stdin, (message) => {
  const waiting = message && pending.get(message.id);
  if (!waiting) return;
  pending.delete(message.id);
  const { client, clientId } = waiting;
  if (!client.destroyed) client.write(JSON.stringify({ ...message, id: clientId }) + '\n');
});
process.stdin.on('end', () => process.exit(0));
process.stdin.on('error', () => process.exit(0));

function serve(client) {
  readLines(client, (line) => {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      client.write(JSON.stringify({ ok: false, error: 'Requests are one JSON object per line.' }) + '\n');
      return;
    }
    const { id: clientId = null, ...rest } = request || {};
    const id = nextId++;
    pending.set(id, { client, clientId });
    send({ id, request: rest });
  });
  client.on('error', () => {});
  client.on('close', () => {
    for (const [id, waiting] of pending) if (waiting.client === client) pending.delete(id);
  });
}

/** Resolves true if a host answers on the socket, false if the file is left over. */
function socketAlive() {
  return new Promise((resolve) => {
    const probe = net.connect(SOCKET);
    probe.once('connect', () => {
      probe.destroy();
      resolve(true);
    });
    probe.once('error', () => resolve(false));
  });
}

/** Binds the socket with mode 0600 from the start: the umask applies while listen() creates it. */
function listen(server) {
  const umask = process.umask(0o177);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(SOCKET, () => {
      server.off('error', reject);
      resolve();
    });
  }).finally(() => process.umask(umask));
}

/** Removes the file at the socket path, but only a socket: a path set by hand may name a user's file. */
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

async function start() {
  if (path.resolve(path.dirname(SOCKET)) === path.resolve(DEFAULT_DIR)) {
    fs.mkdirSync(DEFAULT_DIR, { recursive: true, mode: 0o700 });
    fs.chmodSync(DEFAULT_DIR, 0o700);
  }
  const server = net.createServer(serve);
  for (let attempt = 1; ; attempt++) {
    try {
      await listen(server);
      break;
    } catch (error) {
      // EADDRINUSE: the file exists. EEXIST: another host removed a stale file and bound it first.
      if (error.code !== 'EADDRINUSE' && error.code !== 'EEXIST') throw error;
      // After a reload the previous host may still be on its way out: wait for it. A host that
      // keeps answering belongs to another Chrome profile, and is left alone.
      if (await socketAlive()) {
        if (attempt >= BIND_ATTEMPTS) {
          throw new Error(`Another Tab Sweeper bridge already serves ${SOCKET} (Tab Sweeper in a second Chrome profile?)`, {
            cause: error,
          });
        }
        await new Promise((r) => setTimeout(r, BIND_RETRY_MS));
      } else {
        removeStaleSocket();
      }
    }
  }
  fs.chmodSync(SOCKET, 0o600);
  send({ type: 'hello', socket: SOCKET, pid: process.pid });
}

start().catch((error) => {
  send({ type: 'hostError', error: String(error.message || error) });
  setTimeout(() => process.exit(1), 100);
});
