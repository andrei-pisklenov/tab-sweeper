// Registers the agent bridge with Chrome (yarn agent:install), or removes it (--uninstall).
//
// Chrome starts a native messaging host only if a manifest file with the host's name lists the
// extension's ID in allowed_origins. This script writes that manifest into the browser's
// NativeMessagingHosts folder, plus a small launcher that starts agent/host.mjs with the node that
// runs this script: Chrome started from the Dock gets a minimal PATH and would not find node.
//
// Options (tests use the last three to stay inside their own profile):
//   --browser chrome|chromium|brave|edge   which browser's folder (default: chrome)
//   --uninstall                            remove the manifest and the launcher
//   --dir <folder>                         NativeMessagingHosts folder to use instead
//   --launcher <file>                      where to write the launcher (default: agent/launcher.sh)
//   --socket <path>                        socket for the host (default: ~/.tab-sweeper/bridge.sock)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SOCKET, HOST_NAME, ROOT, extensionId } from '../agent/common.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const uninstall = args.includes('--uninstall');
const browser = option('browser') || 'chrome';

const FOLDERS = {
  darwin: {
    chrome: 'Library/Application Support/Google/Chrome',
    chromium: 'Library/Application Support/Chromium',
    brave: 'Library/Application Support/BraveSoftware/Brave-Browser',
    edge: 'Library/Application Support/Microsoft Edge',
  },
  linux: {
    chrome: '.config/google-chrome',
    chromium: '.config/chromium',
    brave: '.config/BraveSoftware/Brave-Browser',
    edge: '.config/microsoft-edge',
  },
};

function hostsFolder() {
  const custom = option('dir');
  if (custom) return path.resolve(custom);
  const folders = FOLDERS[process.platform];
  if (!folders) {
    throw new Error(`The agent bridge supports macOS and Linux for now (Windows needs a registry entry), not ${process.platform}.`);
  }
  if (!folders[browser]) throw new Error(`Unknown browser "${browser}". Use one of: ${Object.keys(folders).join(', ')}.`);
  return path.join(os.homedir(), folders[browser], 'NativeMessagingHosts');
}

const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

const folder = hostsFolder();
const manifestFile = path.join(folder, `${HOST_NAME}.json`);
const launcher = path.resolve(option('launcher') || path.join(ROOT, 'agent', 'launcher.sh'));
const socket = option('socket') ? path.resolve(option('socket')) : null;

if (uninstall) {
  const removed = [manifestFile, launcher].filter((file) => fs.existsSync(file));
  for (const file of removed) fs.rmSync(file);
  console.log(removed.length ? `Removed:\n  ${removed.join('\n  ')}` : 'Nothing to remove.');
  console.log('Tab Sweeper notices on its next connection attempt. Agent access in its settings shows "Not set up".');
  process.exit(0);
}

const host = path.join(ROOT, 'agent', 'host.mjs');
fs.mkdirSync(path.dirname(launcher), { recursive: true });
fs.writeFileSync(
  launcher,
  [
    '#!/bin/sh',
    '# Written by yarn agent:install: starts the Tab Sweeper bridge for Chrome.',
    '# Chrome may start it with a minimal PATH, so node is given by its full path.',
    ...(socket ? [`TAB_SWEEPER_SOCKET=${shellQuote(socket)}`, 'export TAB_SWEEPER_SOCKET'] : []),
    `exec ${shellQuote(process.execPath)} ${shellQuote(host)} "$@"`,
    '',
  ].join('\n'),
  { mode: 0o755 }
);
fs.chmodSync(launcher, 0o755);

fs.mkdirSync(folder, { recursive: true });
const manifest = {
  name: HOST_NAME,
  description: 'Tab Sweeper bridge for AI agents',
  path: launcher,
  type: 'stdio',
  allowed_origins: [`chrome-extension://${extensionId()}/`],
};
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');

console.log(`Registered the Tab Sweeper bridge:
  ${manifestFile}
  ${launcher} (runs ${host} with ${process.execPath})
Agents reach it at ${socket || DEFAULT_SOCKET}.

Tab Sweeper connects the next time you switch tabs (at most once a minute) or open its settings page.
Then try: node agent/tabs.mjs status
If you remove or upgrade this version of node, run yarn agent:install again.`);
