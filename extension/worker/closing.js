/*
 * Closing tabs, always with a restore entry first, and reopening them from the restore list.
 * Part of specs/001-tab-auto-close; agents close through the same functions (003).
 */
'use strict';

/**
 * Saves a restore entry for every tab, then closes the tabs. Returns the entries of the closed tabs,
 * each with the tabId it had (not stored).
 */
async function closeTabs(tabs, reason) {
  if (!tabs.length) return [];
  const batch = crypto.randomUUID();
  const closedAt = Date.now();
  const byTab = new Map(
    tabs.map((tab) => [
      tab.id,
      {
        id: crypto.randomUUID(),
        batch,
        reason,
        closedAt,
        title: tab.title || tabUrl(tab),
        url: tabUrl(tab),
        favIconUrl: tab.favIconUrl && tab.favIconUrl.length <= MAX_FAVICON_URL_LENGTH ? tab.favIconUrl : '',
      },
    ])
  );
  // The restore list is written first, so no tab is closed without a way back.
  await addClosedEntries([...byTab.values()]);

  const failed = [];
  try {
    await chrome.tabs.remove([...byTab.keys()]);
  } catch {
    // Chrome closes the tabs one by one and stops at the first it cannot close (for example one
    // the user closed in the meantime), so the tabs before it are gone already. Close the rest
    // separately. A tab that is gone counts as closed and keeps its restore entry.
    for (const tabId of byTab.keys()) {
      const open = await chrome.tabs.get(tabId).then(
        () => true,
        () => false
      );
      if (!open) continue;
      try {
        await chrome.tabs.remove(tabId);
      } catch {
        failed.push(byTab.get(tabId).id);
      }
    }
  }
  if (failed.length) await removeClosedEntries(failed);

  const closed = [...byTab].filter(([, e]) => !failed.includes(e.id)).map(([tabId, e]) => ({ ...e, tabId }));
  const stillOpen = new Set((await chrome.tabs.query({})).map(tabUrl));
  const forget = [...new Set(closed.map((e) => e.url))].filter((url) => !stillOpen.has(url));
  if (forget.length) await chrome.storage.local.remove(forget.map(trackKey));

  // The badge counts tabs closed without the user asking; Close now, setup and agents were asked.
  if (closed.length && !['manual', 'setup', 'agent'].includes(reason)) {
    const { unseenClosed = 0 } = await chrome.storage.local.get('unseenClosed');
    await chrome.storage.local.set({ unseenClosed: unseenClosed + closed.length });
  }
  return closed;
}

/**
 * Adds entries to the restore list, newest first, and keeps the newest MAX_CLOSED_ENTRIES. One
 * batch larger than that is kept whole, so no tab of it closes without an entry; the next
 * addition trims the list again.
 */
async function addClosedEntries(entries) {
  const { closed = [] } = await chrome.storage.local.get('closed');
  const ids = new Set(entries.map((e) => e.id));
  const merged = [...entries, ...closed.filter((e) => !ids.has(e.id))]
    .sort((a, b) => b.closedAt - a.closedAt)
    .slice(0, Math.max(MAX_CLOSED_ENTRIES, entries.length));
  await chrome.storage.local.set({ closed: merged });
}

async function removeClosedEntries(ids) {
  const drop = new Set(ids);
  const { closed = [] } = await chrome.storage.local.get('closed');
  await chrome.storage.local.set({ closed: closed.filter((e) => !drop.has(e.id)) });
}

/** Reopens entries in the background of the last focused window and takes them off the list. */
async function restoreEntries(ids) {
  const wanted = new Set(ids || []);
  const { closed = [] } = await chrome.storage.local.get('closed');
  const entries = closed.filter((e) => wanted.has(e.id)).sort((a, b) => a.closedAt - b.closedAt);
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  const restored = [];
  const failed = [];
  for (const entry of entries) {
    try {
      // A restored tab starts a fresh countdown.
      await chrome.storage.local.set({ [trackKey(entry.url)]: Date.now() });
      await chrome.tabs.create({ url: entry.url, active: false, ...(win ? { windowId: win.id } : {}) });
      restored.push(entry.id);
    } catch (error) {
      failed.push({ id: entry.id, error: errorText(error) });
    }
  }
  await removeClosedEntries(restored);
  return { restored: restored.length, failed };
}
