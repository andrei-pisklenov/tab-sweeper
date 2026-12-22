/*
 * The check that closes due tabs (every CHECK_PERIOD_MINUTES, at a browser start and on Close
 * now), the large-batch hold, Keep, the last step of the first-run setup, and the toolbar badge.
 * Part of specs/001-tab-auto-close.
 */
'use strict';

/** Queues a check behind the other storage work (see runCheckNow). */
function runCheck(reason) {
  return serialized(() => runCheckNow(reason));
}

/**
 * Runs a check: "alarm", "startup" or "manual" (the popup's Close now button). Call it only from
 * work that is already serialized. An automatic check that would close more than
 * settings.confirmAbove tabs closes nothing and records them as "held" instead; they wait until
 * the user closes or keeps them in the popup.
 */
async function runCheckNow(reason) {
  await ready;
  const [settings, ctx, tabs] = await Promise.all([getSettings(), loadContext(), chrome.tabs.query({})]);
  await reconcileTracking(tabs, ctx);

  let result;
  if (!ctx.setupDone) {
    result = { closed: 0, skipped: 'setup' };
  } else if (settings.paused && reason !== 'manual') {
    result = { closed: 0, skipped: 'paused' };
  } else {
    const due = evaluateTabs(tabs, settings, ctx).filter((e) => e.due).map((e) => e.tab);
    const { held = null } = await chrome.storage.local.get('held');
    if (reason !== 'manual' && needsConfirmation(due.length, settings, held)) {
      await chrome.storage.local.set({ held: { count: due.length, since: held ? held.since : Date.now() } });
      result = { closed: 0, held: due.length };
    } else {
      const entries = await closeTabs(due, reason);
      if (held) await chrome.storage.local.remove('held');
      result = { closed: entries.length, entryIds: entries.map((e) => e.id) };
    }
  }
  await chrome.storage.local.set({ lastCheck: { at: Date.now(), reason, ...result } });
  return result;
}

/** Updates the number of held tabs after the user kept some, or drops the hold when none are due. */
async function syncHeld() {
  const { held } = await chrome.storage.local.get('held');
  if (!held) return null;
  const [settings, ctx, tabs] = await Promise.all([getSettings(), loadContext(), chrome.tabs.query({})]);
  const count = evaluateTabs(tabs, settings, ctx).filter((e) => e.due).length;
  if (!count || !settings.confirmLarge) {
    await chrome.storage.local.remove('held');
    return null;
  }
  if (count !== held.count) await chrome.storage.local.set({ held: { ...held, count } });
  return { ...held, count };
}

/** "Keep" in a preview list: the tab starts a fresh countdown. */
async function keepTabs(tabIds) {
  const now = Date.now();
  const set = {};
  for (const tabId of tabIds || []) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && tabUrl(tab)) set[trackKey(tabUrl(tab))] = now;
  }
  if (Object.keys(set).length) await chrome.storage.local.set(set);
  return { kept: Object.keys(set).length };
}

/** Last step of the first-run setup: close what the user left checked, keep the rest. */
async function completeSetup({ closeTabIds = [], keepTabIds = [] }, sender) {
  await keepTabs(keepTabIds);
  await chrome.storage.local.set({ setupDone: true });
  const tabs = await chrome.tabs.query({});
  const ids = new Set(closeTabIds);
  if (sender && sender.tab) ids.delete(sender.tab.id);
  // Fixed rules apply here too, whatever the page sent.
  const toClose = tabs.filter((t) => ids.has(t.id) && !t.pinned && !t.active);
  const entries = await closeTabs(toClose, 'setup');
  await chrome.storage.local.set({ lastCheck: { at: Date.now(), reason: 'setup', closed: entries.length } });
  return { closed: entries.length, entryIds: entries.map((e) => e.id) };
}

async function ensureAlarm() {
  const alarm = await chrome.alarms.get(CHECK_ALARM);
  if (!alarm || alarm.periodInMinutes !== CHECK_PERIOD_MINUTES) {
    await chrome.alarms.create(CHECK_ALARM, {
      delayInMinutes: CHECK_PERIOD_MINUTES,
      periodInMinutes: CHECK_PERIOD_MINUTES,
    });
  }
}

async function updateBadge() {
  const [{ setupDone, unseenClosed = 0, held }, settings] = await Promise.all([
    chrome.storage.local.get(['setupDone', 'unseenClosed', 'held']),
    getSettings(),
  ]);
  let text = '';
  let color = '#3b5bdb';
  let title = `Tab Sweeper: closes tabs not opened for ${formatDays(settings.days)}`;
  if (!setupDone) {
    text = '!';
    color = '#d97706';
    title = 'Tab Sweeper: finish the setup to start';
  } else if (settings.paused) {
    text = 'off';
    color = '#6b7280';
    title = 'Tab Sweeper: paused';
  } else if (held && held.count > 0) {
    text = held.count > 99 ? '99+' : String(held.count);
    color = '#d97706';
    title = `Tab Sweeper: ${plural(held.count, 'tab waits', 'tabs wait')} for your OK before closing`;
  } else if (unseenClosed > 0) {
    text = unseenClosed > 99 ? '99+' : String(unseenClosed);
    title += ` (${unseenClosed} closed since you last looked)`;
  }
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title });
}
