#!/usr/bin/env node
// Tab Sweeper from the terminal, for AI agents (Claude Code, Codex) and people: lists the open tabs
// with what Tab Sweeper knows about them, closes or keeps tabs, and restores closed ones. It talks
// to the extension in Chrome through the bridge (host.mjs); see AGENTS.md for how agents use it.
import net from 'node:net';
import { readLines, socketPath } from './common.mjs';

const USAGE = `Usage: node agent/tabs.mjs <command> [options]

Commands:
  status                      the rule, tab counts, and whether tabs wait for an OK
  list [--due] [--full-urls]  open tabs: due now, closes later (time left) or always kept (why)
  close <tabId>...            close these tabs; pinned, active and kept tabs are refused
  keep <tabId>...             restart the countdown of these tabs
  closed [words] [--limit N] [--full-urls]
                              the restore list, newest first, filtered by words in title or URL
  restore <restoreId>...      reopen closed tabs in the background

Options:
  --full-urls      include query strings and fragments (left out by default: they often hold tokens)
  --socket <path>  bridge socket (default: ~/.tab-sweeper/bridge.sock, or TAB_SWEEPER_SOCKET)
  --help, -h       print this usage and exit

Output is JSON. Exit codes: 0 done, 1 refused or failed, 2 Tab Sweeper not reachable or the
connection closed before an answer, 64 usage.`;

const TIMEOUT_MS = 15_000;

function fail(code, message) {
  process.stderr.write(message.endsWith('\n') ? message : message + '\n');
  process.exit(code);
}

function parse(argv) {
  const words = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg === '--full-urls') flags.fullUrls = true;
    else if (arg === '--due') flags.due = true;
    else if (arg === '--limit' || arg === '--socket') {
      if (i + 1 >= argv.length) fail(64, `${arg} needs a value.\n\n${USAGE}`);
      flags[arg.slice(2)] = argv[++i];
    } else if (arg.startsWith('--')) fail(64, `Unknown option ${arg}.\n\n${USAGE}`);
    else words.push(arg);
  }
  return { command: words[0], args: words.slice(1), flags };
}

function tabIds(args, command) {
  if (!args.length) fail(64, `${command} needs at least one tab ID (the "id" from list).\n\n${USAGE}`);
  const ids = args.flatMap((a) => a.split(',')).filter(Boolean);
  const bad = ids.filter((a) => !/^\d+$/.test(a));
  if (bad.length) fail(64, `Tab IDs are numbers from list, not: ${bad.join(', ')}\n\n${USAGE}`);
  return ids.map(Number);
}

function buildRequest({ command, args, flags }) {
  switch (command) {
    case 'status':
      return { type: 'status' };
    case 'list':
      return { type: 'list', dueOnly: !!flags.due, fullUrls: !!flags.fullUrls };
    case 'close':
      return { type: 'close', tabIds: tabIds(args, 'close') };
    case 'keep':
      return { type: 'keep', tabIds: tabIds(args, 'keep') };
    case 'closed':
      return { type: 'closed', search: args.join(' '), limit: flags.limit ? Number(flags.limit) : 50, fullUrls: !!flags.fullUrls };
    case 'restore': {
      const ids = args.flatMap((a) => a.split(',')).filter(Boolean);
      if (!ids.length) fail(64, `restore needs at least one restore ID (the "restoreId" from closed).\n\n${USAGE}`);
      return { type: 'restore', restoreIds: ids };
    }
    default:
      return fail(64, command ? `Unknown command "${command}".\n\n${USAGE}` : USAGE);
  }
}

/** JSON with one line per object in a list, so long tab lists stay readable and compact. */
function format(value, indent = '') {
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    if (value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      return '[\n' + value.map((v) => `${indent}  ${JSON.stringify(v)}`).join(',\n') + `\n${indent}]`;
    }
    return JSON.stringify(value);
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return '{}';
    return '{\n' + entries.map(([k, v]) => `${indent}  ${JSON.stringify(k)}: ${format(v, indent + '  ')}`).join(',\n') + `\n${indent}}`;
  }
  return JSON.stringify(value);
}

const parsed = parse(process.argv.slice(2));
if (parsed.flags.help) {
  process.stdout.write(USAGE + '\n');
  process.exit(0);
}
const request = buildRequest(parsed);
const socket = parsed.flags.socket || socketPath();

// A reader that stops early (`| head`) closes the pipe: end quietly, as other command-line tools do.
process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit();
  throw error;
});

const client = net.connect(socket);
const timer = setTimeout(() => fail(1, `No answer from Tab Sweeper within ${TIMEOUT_MS / 1000} s.`), TIMEOUT_MS);
client.on('connect', () => client.write(JSON.stringify({ id: 1, ...request }) + '\n'));
client.on('error', (error) => {
  if (['ENOENT', 'ECONNREFUSED', 'ENOTSOCK'].includes(error.code)) {
    fail(
      2,
      'Tab Sweeper is not reachable. Check that Chrome is running with Tab Sweeper 1.3 or later, that ' +
        '"Let AI agents manage tabs" is on in its settings, and that "yarn agent:install" was run once ' +
        `in the tab-sweeper folder. (No bridge answers on ${socket}.)`
    );
  }
  fail(1, `Tab Sweeper bridge error: ${error.message}`);
});
const closedEarly = () => fail(2, 'The Tab Sweeper bridge closed the connection before answering (Chrome quit, or the extension reloaded). Try again.');
client.on('close', closedEarly);
let answered = false;
readLines(client, (line) => {
  if (answered) return; // One request, one answer: ignore anything after it.
  answered = true;
  clearTimeout(timer);
  client.off('close', closedEarly);
  client.destroy();
  let response;
  try {
    response = JSON.parse(line);
  } catch {
    fail(1, `Unexpected answer from the bridge: ${line.slice(0, 200)}`);
  }
  if (!response.ok) fail(1, `Tab Sweeper: ${response.error}`);
  // No process.exit() here: on macOS a write to a pipe is asynchronous, and exiting would drop
  // everything beyond the first 64 KiB. Node.js exits by itself once the output has drained.
  process.exitCode = 0;
  process.stdout.write(format(response.result) + '\n');
});
