/*
 * When each address was last opened: the worker's own timestamp per URL in chrome.storage.local
 * ("t:<url>"; core.js explains how it is combined with Chrome's lastAccessed). Kept in step with
 * the tab events (wired in background.js) and at every check. Part of specs/001-tab-auto-close.
 */
'use strict';

// chrome.storage.session key prefix for the URL each tab shows ("u:<tabId>"), so that a closed or
// navigated tab can forget the URL it had (see forgetIfGone).
const TAB_URL_PREFIX = 'u:';

/** Activation is the moment a tab counts as "opened". */
async function trackActivation(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const url = tab && tabUrl(tab);
  if (url) await chrome.storage.local.set({ [trackKey(url)]: Date.now() });
}

/**
 * A URL showing up in a tab: the active tab is being looked at; a background tab was just opened
 * (or navigated), unless this is session restore bringing back a tab we already track.
 */
async function trackNewUrl(tabId, url, tab) {
  await ready;
  // The tab left the URL it showed before: forget that URL's time if no other tab shows it.
  const urlKey = TAB_URL_PREFIX + tabId;
  const { [urlKey]: previous } = await chrome.storage.session.get(urlKey);
  await chrome.storage.session.set({ [urlKey]: url });
  if (previous && previous !== url) await forgetIfGone(previous);
  const key = trackKey(url);
  if (tab.active) {
    await chrome.storage.local.set({ [key]: Date.now() });
    return;
  }
  const { startupAt, [key]: current } = await chrome.storage.local.get(['startupAt', key]);
  const lastAccessed = typeof tab.lastAccessed === 'number' ? tab.lastAccessed : Date.now();
  // Session restore reopening a tab we already track: its lastAccessed was reset, keep ours.
  if (typeof current === 'number' && isRestoreReset(lastAccessed, startupAt)) return;
  if (typeof current !== 'number' || lastAccessed > current) {
    await chrome.storage.local.set({ [key]: lastAccessed });
  }
}

/**
 * A closed tab forgets its URL's time if no other tab shows the URL. Not when its window closes:
 * quitting Chrome looks the same, and session restore brings those tabs back with their times.
 */
async function trackRemoval(tabId, isWindowClosing) {
  await ready;
  const urlKey = TAB_URL_PREFIX + tabId;
  const { [urlKey]: url } = await chrome.storage.session.get(urlKey);
  await chrome.storage.session.remove(urlKey);
  if (url && !isWindowClosing) await forgetIfGone(url);
}

/**
 * Removes a URL's timestamp once no tab shows the URL, as closeTabs() does for its own closes.
 * A time left behind would survive a quit, and a new background tab on that URL right after the
 * next start would take it over as if session restore had brought the tab back (isRestoreReset).
 */
async function forgetIfGone(url) {
  const open = (await chrome.tabs.query({})).some((t) => tabUrl(t) === url);
  if (!open) await chrome.storage.local.remove(trackKey(url));
}

/**
 * Keeps the per-URL timestamps in step with the open tabs:
 * - every window's active tab is being looked at right now;
 * - URLs we have no timestamp for get Chrome's lastAccessed;
 * - timestamps of URLs that are no longer open are dropped (not right after a start, when session
 *   restore may still be reopening tabs).
 */
async function reconcileTracking(tabs, ctx) {
  const set = {};
  const open = new Set();
  const activeUrls = new Set();
  for (const tab of tabs) {
    const url = tabUrl(tab);
    if (!url) continue;
    open.add(url);
    if (tab.active) activeUrls.add(url);
  }
  for (const url of activeUrls) set[url] = ctx.realNow;
  // The URL each tab shows, also for tabs that opened before the worker saw them (after a reload).
  const shown = Object.fromEntries(tabs.filter((t) => tabUrl(t)).map((t) => [TAB_URL_PREFIX + t.id, tabUrl(t)]));
  if (Object.keys(shown).length) await chrome.storage.session.set(shown);
  for (const tab of tabs) {
    const url = tabUrl(tab);
    if (!url || activeUrls.has(url) || ctx.track[url] != null) continue;
    const seen = typeof tab.lastAccessed === 'number' ? tab.lastAccessed : ctx.realNow;
    set[url] = Math.max(set[url] ?? 0, seen);
  }

  const remove = [];
  const settled = ctx.startupAt == null || ctx.realNow - ctx.startupAt > PRUNE_GRACE_AFTER_START_MS;
  if (settled) {
    for (const url of Object.keys(ctx.track)) if (!open.has(url)) remove.push(url);
  }

  if (Object.keys(set).length) {
    await chrome.storage.local.set(Object.fromEntries(Object.entries(set).map(([url, t]) => [trackKey(url), t])));
  }
  if (remove.length) await chrome.storage.local.remove(remove.map(trackKey));
  Object.assign(ctx.track, set);
  for (const url of remove) delete ctx.track[url];
}
