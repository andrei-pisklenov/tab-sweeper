/*
 * The connection to the agent bridge host. Part of specs/003-agent-bridge.
 *
 * AI agents (Claude Code, Codex) reach the extension through a native messaging host: the worker
 * connects to it, Chrome starts agent/host.mjs, and the host serves a Unix socket that the CLI
 * agent/tabs.mjs talks to. Nothing outside Chrome can call into an extension, so the extension
 * connects out. Without the host installed (yarn agent:install), connectNative fails right away
 * with "Specified native messaging host not found."; the next tab switch (at most once a minute),
 * alarm or worker start tries again. The state goes to chrome.storage.session for the settings page.
 */
'use strict';

const BRIDGE_HOST = 'tab_sweeper.bridge';
const BRIDGE_RETRY_MS = 60 * 1000;
// How long a connection attempt waits for the host to say hello (or fail) before the next attempt.
const BRIDGE_START_TIMEOUT_MS = 5000;
let bridgePort = null;
let bridgeHostError = '';
let lastBridgeAttempt = 0;
let bridgeTask = null;
let bridgeAgain = false;

async function setBridgeStatus(state, detail = '') {
  await chrome.storage.session.set({ bridge: { state, detail, at: Date.now() } });
}

/**
 * Connects or disconnects the bridge to match the agentAccess setting. Attempts run one at a time
 * (two at once would start two hosts); a call during an attempt runs it once more afterwards.
 */
function connectBridge() {
  if (bridgeTask) {
    bridgeAgain = true;
    return bridgeTask;
  }
  bridgeTask = (async () => {
    do {
      bridgeAgain = false;
      await updateBridge();
    } while (bridgeAgain);
  })().finally(() => {
    bridgeTask = null;
  });
  return bridgeTask;
}

async function updateBridge() {
  lastBridgeAttempt = Date.now();
  const { agentAccess } = await getSettings();
  if (!agentAccess) {
    if (bridgePort) {
      const port = bridgePort;
      bridgePort = null;
      port.disconnect(); // The host sees stdin close and exits.
    }
    await setBridgeStatus('off');
    return;
  }
  if (bridgePort) return;
  bridgeHostError = '';
  await setBridgeStatus('connecting');
  let port;
  try {
    port = chrome.runtime.connectNative(BRIDGE_HOST);
  } catch (error) {
    await setBridgeStatus('error', errorText(error));
    return;
  }
  bridgePort = port;
  // Wait until the host is up (hello) or gone. Checked in Chromium 158: a port disconnected while
  // Chrome is still starting the host leaves the host running with stdin open until Chrome quits,
  // holding the socket. Disconnecting only a started host closes its stdin, and it exits.
  const started = new Promise((resolve) => {
    const timer = setTimeout(resolve, BRIDGE_START_TIMEOUT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    port.onMessage.addListener((msg) => {
      if (msg && (msg.type === 'hello' || msg.type === 'hostError')) done();
    });
    port.onDisconnect.addListener(done);
  });
  port.onMessage.addListener((msg) => onBridgeMessage(port, msg));
  port.onDisconnect.addListener(() => {
    // Reading lastError marks it as handled; an unread one is logged as an error.
    const message = (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'The bridge stopped.';
    if (bridgePort !== port) return; // Disconnected on purpose, or replaced.
    bridgePort = null;
    const state = /not found/i.test(message) ? 'not-installed' : 'error';
    setBridgeStatus(state, bridgeHostError || message).catch(console.error);
  });
  await started;
}

function onBridgeMessage(port, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    setBridgeStatus('connected', String(msg.socket || '')).catch(console.error);
    return;
  }
  if (msg.type === 'hostError') {
    bridgeHostError = String(msg.error || '');
    return;
  }
  if (msg.id == null || !msg.request) return;
  const handler = ownHandler(agentHandlers, msg.request.type);
  const run = handler
    ? serialized(() => handler(msg.request))
    : Promise.reject(new Error(`Unknown request "${msg.request.type}"`));
  run.then(
    (result) => port.postMessage({ id: msg.id, ok: true, result }),
    (error) => port.postMessage({ id: msg.id, ok: false, error: errorText(error) })
  ).catch(() => {}); // The port may be gone by now.
}
