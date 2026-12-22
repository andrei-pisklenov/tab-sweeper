// Shared by the native host (host.mjs), the CLI (tabs.mjs) and the install script.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOST_NAME = 'tab_sweeper.bridge';

/** The socket the host serves and the CLI connects to; TAB_SWEEPER_SOCKET changes it (tests do). */
export const DEFAULT_SOCKET = path.join(os.homedir(), '.tab-sweeper', 'bridge.sock');
export function socketPath() {
  return process.env.TAB_SWEEPER_SOCKET || DEFAULT_SOCKET;
}

/** The extension ID follows from the "key" in manifest.json, so the host only lets this ID in. */
export function extensionId() {
  const { key } = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
  const hash = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return [...hash].map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
}

/** Native messaging frames: a 32-bit length in native byte order (little-endian here), then JSON. */
export function encodeNative(message) {
  const body = Buffer.from(JSON.stringify(message));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

/** Calls onMessage for every complete frame in the stream. */
export function readNative(stream, onMessage) {
  let buffer = Buffer.alloc(0);
  stream.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE(0);
      if (buffer.length < 4 + length) break;
      const body = buffer.subarray(4, 4 + length);
      buffer = buffer.subarray(4 + length);
      try {
        onMessage(JSON.parse(body.toString('utf8')));
      } catch {
        // A frame that is not JSON is dropped; Chrome only sends JSON.
      }
    }
  });
}

/** Calls onLine for every newline-terminated line (the socket protocol is one JSON object per line). */
export function readLines(stream, onLine) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    pending += chunk;
    let i;
    while ((i = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, i).trim();
      pending = pending.slice(i + 1);
      if (line) onLine(line);
    }
  });
}
