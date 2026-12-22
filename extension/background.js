/*
 * Service worker entry. It loads the worker's scripts, registers every event that wakes it, and
 * runs the start-up work. All scripts are classic scripts in one global scope, so the functions of
 * one are globals in the others (and in the tests, which call them through the worker):
 *
 * - core.js                   settings, domains, "last opened", evaluation, formatting; the pages load it too
 * - worker/tracking.js        when each address was last opened (specs/001-tab-auto-close)
 * - worker/closing.js         closing with a restore entry first, and restoring (001)
 * - worker/checks.js          the check, the large-batch hold, Keep, the setup's last step, alarm, badge (001)
 * - worker/release.js         reloading for a new release (specs/002-release-self-update)
 * - worker/agent-view.js      tab addresses and titles as agents get them (specs/003-agent-bridge)
 * - worker/agent-requests.js  the requests agents can send (003)
 * - worker/bridge.js          the native messaging connection to the bridge host (003)
 *
 * The worker holds no state in memory: everything lives in chrome.storage, because MV3 workers are
 * stopped after ~30 s of idle time. In memory there is only a promise chain that runs storage
 * updates one after the other while the worker is alive, the time of the last release check
 * (losing it only means an extra check), and the port to the agent bridge (an open native port
 * keeps the worker alive, and a new worker connects again).
 */
'use strict';
importScripts(
  'core.js',
  'worker/tracking.js',
  'worker/closing.js',
  'worker/checks.js',
  'worker/release.js',
  'worker/agent-view.js',
  'worker/agent-requests.js',
  'worker/bridge.js'
);

/* ---------- Session start ---------- */

// chrome.storage.session is empty after every browser start, so the first worker run in a session
// records the start time (it tells lastAccessed values that session restore reset, see core.js)
// and runs the startup check. This does not depend on runtime.onStartup, which Chrome does not
// send in every case (for example not to extensions loaded with --load-extension).
const ready = initSession();

async function initSession() {
  try {
    const { sessionStart } = await chrome.storage.session.get('sessionStart');
    if (typeof sessionStart === 'number') return { sessionStart, isNewSession: false };
    // Reloading for a new release clears chrome.storage.session too, but the browser session goes
    // on: carry it over instead of running the startup check (see checkForRelease).
    const { selfReload } = await chrome.storage.local.get('selfReload');
    if (selfReload) {
      await chrome.storage.local.remove('selfReload');
      const age = Date.now() - selfReload.at;
      if (typeof selfReload.sessionStart === 'number' && age >= 0 && age < SELF_RELOAD_MAX_MS) {
        await chrome.storage.session.set({ sessionStart: selfReload.sessionStart });
        return { sessionStart: selfReload.sessionStart, isNewSession: false };
      }
    }
    const now = Date.now();
    await chrome.storage.session.set({ sessionStart: now });
    await chrome.storage.local.set({ startupAt: now });
    return { sessionStart: now, isNewSession: true };
  } catch (error) {
    console.error('Tab Sweeper: could not record the session start', error);
    return { sessionStart: null, isNewSession: false };
  }
}

/* ---------- Helpers ---------- */

let queue = Promise.resolve();

/** Runs fn after all previously queued work, so storage read-modify-write steps never interleave. */
function serialized(fn) {
  const run = queue.then(() => fn());
  queue = run.catch((error) => console.error('Tab Sweeper:', error));
  return run;
}

/** An error as the text that goes back to a page or an agent. */
function errorText(error) {
  return String((error && error.message) || error);
}

/* ---------- Events ---------- */

chrome.runtime.onInstalled.addListener((details) =>
  serialized(async () => {
    await ready;
    await ensureAlarm();
    await reconcileTracking(await chrome.tabs.query({}), await loadContext());
    const { setupDone } = await chrome.storage.local.get('setupDone');
    if (details.reason === 'install' && !setupDone) {
      await chrome.tabs.create({ url: SETUP_PAGE });
    }
    await updateBadge();
  })
);

// Registered so Chrome starts the worker when the browser starts; the startup check itself runs
// from the session detection under "Start-up" at the end of this file.
chrome.runtime.onStartup.addListener(() => ready);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== CHECK_ALARM) return;
  serialized(() => runCheckNow('alarm'));
  serialized(checkForRelease);
  connectBridge().catch(console.error);
});

// Activation is the moment a tab counts as "opened".
chrome.tabs.onActivated.addListener(({ tabId }) => {
  serialized(() => trackActivation(tabId));
  if (Date.now() - lastReleaseCheck >= RELEASE_CHECK_INTERVAL_MS) serialized(checkForRelease);
  if (!bridgePort && Date.now() - lastBridgeAttempt >= BRIDGE_RETRY_MS) connectBridge().catch(console.error);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url) serialized(() => trackNewUrl(tabId, info.url, tab));
});

chrome.tabs.onRemoved.addListener((tabId, { isWindowClosing }) => {
  serialized(() => trackRemoval(tabId, isWindowClosing));
});

chrome.storage.onChanged.addListener((changes, area) => {
  const relevant =
    (area === 'sync' && 'settings' in changes) ||
    (area === 'local' && ('setupDone' in changes || 'unseenClosed' in changes || 'held' in changes));
  if (relevant) updateBadge().catch(console.error);
  if (area === 'sync' && 'settings' in changes) connectBridge().catch(console.error);
});

/* ---------- Messages from the popup and the options page ---------- */

const pageHandlers = {
  closeNow: () => runCheckNow('manual'),
  restore: ({ ids }) => restoreEntries(ids),
  clearClosed: async () => {
    await chrome.storage.local.set({ closed: [] });
  },
  putBackClosed: ({ entries }) => addClosedEntries(entries),
  keepTabs: async ({ tabIds }) => {
    const result = await keepTabs(tabIds);
    await syncHeld();
    return result;
  },
  completeSetup: (msg, sender) => completeSetup(msg, sender),
  popupOpened: async () => {
    await chrome.storage.local.set({ unseenClosed: 0 });
    await syncHeld();
  },
  // The settings page asks for a connection attempt when it opens or gets focus, so the status
  // turns "connected" right after yarn agent:install.
  connectBridge: () => {
    connectBridge().catch(console.error);
  },
};

/** A handler of the table by its own name only, so "constructor" or "toString" find nothing. */
function ownHandler(table, type) {
  return typeof type === 'string' && Object.hasOwn(table, type) ? table[type] : null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && ownHandler(pageHandlers, msg.type);
  if (!handler) return false;
  serialized(() => handler(msg, sender)).then(
    (result) => sendResponse({ ok: true, result }),
    (error) => sendResponse({ ok: false, error: errorText(error) })
  );
  return true;
});

/* ---------- Start-up ---------- */

ready
  .then(async ({ isNewSession }) => {
    await ensureAlarm();
    await updateBadge();
    if (isNewSession) await runCheck('startup');
    connectBridge().catch(console.error);
    await serialized(checkForRelease);
  })
  .catch(console.error);
