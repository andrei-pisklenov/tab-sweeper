/*
 * The requests agents can send through the bridge (agent/tabs.mjs → agent/host.mjs → bridge.js).
 * Every request checks the setting, and the extension itself refuses what agents must not do.
 * Part of specs/003-agent-bridge.
 */
'use strict';

// What agents hear when Chrome runs the source folder instead of the release copy (002).
const SOURCE_COPY_WARNING =
  'Tab Sweeper is loaded from its source folder (tab-sweeper/extension), where the code is edited: it does ' +
  'not update itself, and a reload can pick up unfinished changes. In chrome://extensions, click "Load ' +
  'unpacked" and choose tab-sweeper/release/extension (run yarn release first if it does not exist). ' +
  'That replaces this copy and keeps all settings and closed tabs.';

const iso = (ms) => new Date(ms).toISOString();

/** Tab IDs from a request: integers, without duplicates. */
function requestedIds(ids, what) {
  const list = Array.isArray(ids) ? ids : [];
  const valid = [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= 0))];
  if (!valid.length) throw new Error(`Name at least one ${what}.`);
  return valid;
}

/** Each request checks the setting itself too, in case a request was already on its way. */
async function agentSettings() {
  const settings = await getSettings();
  if (!settings.agentAccess) throw new Error('Agent access is off in the Tab Sweeper settings.');
  return settings;
}

const agentHandlers = {
  /** The rule, the counts and whether anything waits for an OK. */
  status: async () => {
    const settings = await agentSettings();
    const [entries, ctx, { closed = [], held = null }] = await Promise.all([
      evaluateOpenTabs(settings),
      loadContext(),
      chrome.storage.local.get(['closed', 'held']),
    ]);
    return {
      version: chrome.runtime.getManifest().version,
      setupDone: ctx.setupDone,
      rule: { closeAfterDays: settings.days, paused: settings.paused, keptSites: settings.whitelist },
      tabs: {
        open: entries.length,
        due: entries.filter((e) => e.due).length,
        kept: entries.filter((e) => e.protectedBy).length,
      },
      waitingForOk: held ? held.count : 0,
      restoreList: closed.length,
      ...(isReleaseCopy() ? {} : { warning: SOURCE_COPY_WARNING }),
    };
  },

  /** Every open tab: due now, closes later (with the time left) or always kept (with the reason). */
  list: async ({ fullUrls = false, dueOnly = false } = {}) => {
    const settings = await agentSettings();
    const ctx = await loadContext();
    const entries = await evaluateOpenTabs(settings);
    const rank = (e) => (e.due ? 0 : e.protectedBy ? 2 : 1);
    const sorted = entries
      .filter((e) => !dueOnly || e.due)
      .sort((a, b) =>
        rank(a) - rank(b) ||
        (a.due ? a.lastOpened - b.lastOpened : 0) ||
        (!a.due && !a.protectedBy ? a.timeLeft - b.timeLeft : 0) ||
        (a.protectedBy ? PROTECTION_ORDER.indexOf(a.protectedBy) - PROTECTION_ORDER.indexOf(b.protectedBy) : 0)
      );
    return {
      rule: { closeAfterDays: settings.days, paused: settings.paused, setupDone: ctx.setupDone },
      now: iso(ctx.now),
      ...(isReleaseCopy() ? {} : { warning: SOURCE_COPY_WARNING }),
      tabs: sorted.map((e) => ({
        id: e.tab.id,
        window: e.tab.windowId,
        title: agentTabTitle(e.tab.title, tabUrl(e.tab), fullUrls),
        url: agentUrl(tabUrl(e.tab), fullUrls),
        status: e.due ? 'due' : e.protectedBy ? 'kept' : 'later',
        lastOpened: iso(e.lastOpened),
        unusedFor: formatDuration(Math.max(0, e.age)),
        ...(e.protectedBy ? { keptBecause: PROTECTION_LABELS[e.protectedBy] } : {}),
        ...(!e.due && !e.protectedBy ? { closesIn: formatDuration(e.timeLeft) } : {}),
      })),
    };
  },

  /**
   * Closes the named tabs, due or not. Pinned, active and other kept tabs stay open whatever the
   * agent asks, and nothing closes before the setup is done. Every closed tab goes to the restore list.
   */
  close: async ({ tabIds }) => {
    const settings = await agentSettings();
    const ids = requestedIds(tabIds, 'tab ID');
    const ctx = await loadContext();
    if (!ctx.setupDone) throw new Error('Tab Sweeper is not set up yet. Finish the setup in Chrome first.');
    const tabs = new Map((await chrome.tabs.query({})).map((t) => [t.id, t]));
    const toClose = [];
    const skipped = [];
    for (const id of ids) {
      const tab = tabs.get(id);
      const why = tab && protectionReason(tab, settings);
      if (!tab) skipped.push({ id, reason: 'No open tab has this ID.' });
      else if (why) skipped.push({ id, title: agentTabTitle(tab.title, tabUrl(tab)), reason: `${PROTECTION_LABELS[why]}: always kept.` });
      else toClose.push(tab);
    }
    const entries = await closeTabs(toClose, 'agent');
    await syncHeld();
    return {
      closed: entries.map((e) => ({ id: e.tabId, title: agentTabTitle(e.title, e.url), url: agentUrl(e.url), restoreId: e.id })),
      skipped,
    };
  },

  /** Restarts the countdown of the named tabs, as Keep in the popup does. */
  keep: async ({ tabIds }) => {
    await agentSettings();
    const ids = requestedIds(tabIds, 'tab ID');
    const open = new Set((await chrome.tabs.query({})).map((t) => t.id));
    const result = await keepTabs(ids.filter((id) => open.has(id)));
    await syncHeld();
    return { kept: result.kept, notOpen: ids.filter((id) => !open.has(id)) };
  },

  /** The restore list, newest first, optionally filtered by words in the title or URL. */
  closed: async ({ search = '', limit = 50, fullUrls = false } = {}) => {
    await agentSettings();
    const { closed = [] } = await chrome.storage.local.get('closed');
    const words = String(search).toLowerCase().split(/\s+/).filter(Boolean);
    const matches = closed.filter((e) => {
      const text = `${e.title} ${e.url}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const n = Math.max(1, Math.min(MAX_CLOSED_ENTRIES, Number(limit) || 50));
    return {
      total: closed.length,
      matching: matches.length,
      entries: matches.slice(0, n).map((e) => ({
        restoreId: e.id,
        title: agentTabTitle(e.title, e.url, fullUrls),
        url: agentUrl(e.url, fullUrls),
        closedAt: iso(e.closedAt),
        closedBy: e.reason,
      })),
    };
  },

  /** Reopens entries of the restore list in the background. */
  restore: async ({ restoreIds }) => {
    await agentSettings();
    const ids = [...new Set((Array.isArray(restoreIds) ? restoreIds : []).map(String).filter(Boolean))];
    if (!ids.length) throw new Error('Name at least one restore ID.');
    const { closed = [] } = await chrome.storage.local.get('closed');
    const known = new Set(closed.map((e) => e.id));
    const result = await restoreEntries(ids.filter((id) => known.has(id)));
    return { ...result, notInList: ids.filter((id) => !known.has(id)) };
  },
};
