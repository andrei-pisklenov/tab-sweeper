'use strict';

const state = {
  settings: null,
  setupDone: false,
  all: [],
  due: [],
  held: null,
  nextAt: null,
  nextCount: 0,
  closed: [],
  view: 'due',
  query: '',
};

/* ---------- Data ---------- */

async function load() {
  const [settings, local, alarm] = await Promise.all([
    getSettings(),
    chrome.storage.local.get(['setupDone', 'closed', 'held']),
    chrome.alarms.get(CHECK_ALARM),
  ]);
  state.settings = settings;
  state.setupDone = local.setupDone === true;
  state.closed = Array.isArray(local.closed) ? local.closed : [];
  state.held = local.held || null;
  state.nextAt = alarm ? alarm.scheduledTime : null;
  state.all = await evaluateOpenTabs(settings);
  state.due = state.all.filter((e) => e.due).sort((a, b) => a.lastOpened - b.lastOpened);
  // An overdue alarm (right after the computer wakes) runs now, so count at now, never earlier.
  const at = state.nextAt ? Math.max(state.nextAt, Date.now()) : null;
  state.nextCount = at ? (await computeDueTabs(settings, { at })).length : state.due.length;
  render();
}

let reloadTimer = null;
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => load().catch(console.error), 120);
}

/* ---------- Rendering ---------- */

function render() {
  $('setupCard').hidden = state.setupDone;
  $('main').hidden = !state.setupDone;
  $('statusPill').hidden = !state.setupDone;
  if (!state.setupDone) return;
  renderStatus();
  renderTabs();
  renderDue();
  renderClosed();
  renderAll();
}

/**
 * Tabs an automatic check held back because there were too many at once, and that still wait: a
 * hold ends when nothing is due any more or the guard is off (syncHeld in worker/checks.js).
 */
function heldActive() {
  return Boolean(state.held) && state.settings.confirmLarge && state.due.length > 0;
}

function renderStatus() {
  const { settings } = state;
  const pill = $('statusPill');
  pill.className = `pill ${settings.paused ? 'paused' : 'on'}`;
  pill.textContent = settings.paused ? 'Paused' : 'On';

  const rule = $('ruleText');
  rule.replaceChildren('Closes tabs not opened for ', el('strong', { text: formatDays(settings.days) }));

  const pause = $('pauseBtn');
  pause.replaceChildren(icon(settings.paused ? 'play' : 'pause'), settings.paused ? 'Resume' : 'Pause');
  pause.title = settings.paused ? 'Resume automatic closing' : 'Stop closing tabs automatically until you resume';

  const next = $('nextText');
  next.classList.toggle('warn', !settings.paused && heldActive());
  if (settings.paused) {
    next.replaceChildren(icon('pause'), 'Automatic closing is paused. "Close now" still works.');
  } else if (heldActive()) {
    next.replaceChildren(icon('alert'), `${plural(state.due.length, 'tab waits', 'tabs wait')} for your OK`);
  } else if (state.nextAt) {
    const inText = formatDuration(Math.max(0, state.nextAt - Date.now()));
    const n = state.nextCount;
    const what = !n
      ? 'nothing to close'
      : needsConfirmation(n, settings, state.held)
        ? `${plural(n, 'tab', 'tabs')} due, will ask first`
        : `${plural(n, 'tab', 'tabs')} will close`;
    next.replaceChildren(icon('clock'), `Next check ${formatClock(state.nextAt)} (in ${inText}) · ${what}`);
  } else {
    next.replaceChildren(icon('clock'), `Checks every ${CHECK_PERIOD_MINUTES} minutes and when Chrome starts`);
  }
}

const VIEWS = ['due', 'closed', 'all'];

function renderTabs() {
  for (const view of VIEWS) {
    const tab = $(`tab-${view}`);
    tab.setAttribute('aria-selected', String(state.view === view));
    tab.tabIndex = state.view === view ? 0 : -1;
    $(`view-${view}`).hidden = state.view !== view;
  }
  const dueCount = $('dueCount');
  dueCount.textContent = String(state.due.length);
  dueCount.classList.toggle('hot', state.due.length > 0);
  $('closedCount').textContent = String(state.closed.length);
  $('allCount').textContent = String(state.all.length);
}

function renderDue() {
  const list = $('dueList');
  const button = $('closeNow');
  const n = state.due.length;
  button.disabled = n === 0;
  button.textContent = n ? `Close ${plural(n, 'tab', 'tabs')} now` : 'Close now';

  const held = heldActive();
  const notice = $('heldNotice');
  notice.hidden = !held;
  $('keepAll').hidden = !held;
  if (held) {
    notice.replaceChildren(
      icon('alert'),
      el('span', {}, [
        el('strong', { text: 'Waiting for your OK. ' }),
        `More than ${plural(state.settings.confirmAbove, 'tab was', 'tabs were')} due at once, so none closed ` +
          'automatically. Close them, or keep the ones you still need.',
      ])
    );
  }

  if (!n) {
    list.replaceChildren(
      el('li', { class: 'empty' }, [
        el('span', { class: 'empty-icon' }, icon('check')),
        el('strong', { text: 'Nothing to close' }),
        el('span', { text: `Tabs you haven't opened for ${formatDays(state.settings.days)} show up here.` }),
      ])
    );
    return;
  }
  list.replaceChildren(...state.due.map(dueRow));
}

function dueRow(entry) {
  const { tab } = entry;
  const url = tabUrl(tab);
  return el('li', { class: 'row', 'data-tab-id': String(tab.id) }, [
    el(
      'button',
      {
        class: 'row-main',
        type: 'button',
        title: `Switch to this tab (restarts its countdown)\n${url}`,
        onclick: () => switchToTab(tab),
      },
      [
        faviconEl(tab.favIconUrl, url),
        el('span', { class: 'row-text' }, [
          el('div', { class: 'row-title', text: tab.title || url }),
          el('div', { class: 'row-meta', text: `${siteOf(url)} · ${formatAgo(entry.age)}` }),
        ]),
      ]
    ),
    el('div', { class: 'row-actions' }, [
      el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: 'Keep',
        title: `Keep this tab for another ${formatDays(state.settings.days)}`,
        onclick: () => keepTab(tab),
      }),
    ]),
  ]);
}

function renderClosed() {
  const container = $('closedList');
  const q = state.query.trim().toLowerCase();
  const entries = q
    ? state.closed.filter((e) => (e.title || '').toLowerCase().includes(q) || (e.url || '').toLowerCase().includes(q))
    : state.closed;

  $('searchBox').hidden = state.closed.length === 0;
  $('clearList').disabled = state.closed.length === 0;

  if (!state.closed.length) {
    container.replaceChildren(
      el('div', { class: 'empty' }, [
        el('span', { class: 'empty-icon' }, icon('restore')),
        el('strong', { text: 'No closed tabs yet' }),
        el('span', { text: 'Tabs closed by Tab Sweeper show up here, so you can bring them back.' }),
      ])
    );
    return;
  }
  if (!entries.length) {
    container.replaceChildren(el('div', { class: 'empty' }, [el('span', { text: `No closed tabs match "${state.query}".` })]));
    return;
  }

  const nodes = [];
  let lastLabel = null;
  for (let i = 0; i < entries.length; ) {
    const label = formatDayLabel(entries[i].closedAt);
    if (label !== lastLabel) {
      nodes.push(el('div', { class: 'group-label', text: label }));
      lastLabel = label;
    }
    // Tabs closed by the same check stay together (not while searching, which splits them up).
    let j = i + 1;
    const batch = entries[i].batch;
    if (!q && batch) while (j < entries.length && entries[j].batch === batch) j++;
    const group = entries.slice(i, j);
    nodes.push(group.length > 1 ? batchBlock(group) : el('ul', { class: 'list' }, closedRow(group[0])));
    i = j;
  }
  container.replaceChildren(...nodes);
}

const CLOSE_REASONS = {
  alarm: 'Automatic check',
  startup: 'When Chrome started',
  manual: 'Close now',
  setup: 'Setup',
  agent: 'Closed by an agent',
};

function batchBlock(group) {
  const first = group[0];
  const n = group.length;
  const what = CLOSE_REASONS[first.reason];
  return el('section', { class: 'batch', 'data-batch': first.batch }, [
    el('div', { class: 'batch-head' }, [
      el('span', {
        class: 'batch-label',
        text: [formatClock(first.closedAt), what, plural(n, 'tab', 'tabs')].filter(Boolean).join(' · '),
      }),
      el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: `Restore all ${n}`,
        title: 'Reopen all tabs this check closed, in the background',
        onclick: () => restore(group.map((e) => e.id)),
      }),
    ]),
    el('ul', { class: 'list' }, group.map((e) => closedRow(e, { inBatch: true }))),
  ]);
}

function closedRow(entry, { inBatch = false } = {}) {
  // A batch names its cause in its head; a single entry says only when, unless an agent closed it.
  const when = entry.reason === 'agent' ? `${CLOSE_REASONS.agent} · ${formatClock(entry.closedAt)}` : `closed ${formatClock(entry.closedAt)}`;
  const meta = inBatch ? siteOf(entry.url) : `${siteOf(entry.url)} · ${when}`;
  return el('li', { class: 'row', 'data-entry-id': entry.id }, [
    el('div', { class: 'row-main', title: entry.url }, [
      faviconEl(entry.favIconUrl, entry.url),
      el('span', { class: 'row-text' }, [
        el('div', { class: 'row-title', text: entry.title || entry.url }),
        el('div', { class: 'row-meta', text: meta }),
      ]),
    ]),
    el('div', { class: 'row-actions' }, [
      el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: 'Restore',
        title: 'Reopen this tab in the background',
        onclick: () => restore([entry.id], entry.title),
      }),
    ]),
  ]);
}

function renderAll() {
  const byTitle = (a, b) => (a.tab.title || '').localeCompare(b.tab.title || '');
  const counting = state.all.filter((e) => !e.due && !e.protectedBy).sort((a, b) => a.timeLeft - b.timeLeft);
  const kept = state.all
    .filter((e) => e.protectedBy)
    .sort((a, b) => PROTECTION_ORDER.indexOf(a.protectedBy) - PROTECTION_ORDER.indexOf(b.protectedBy) || byTitle(a, b));
  const sections = [
    ['Due now', state.due],
    ['Closes later', counting],
    ['Always kept', kept],
  ];
  const nodes = [];
  for (const [label, entries] of sections) {
    if (!entries.length) continue;
    nodes.push(el('div', { class: 'group-label', text: `${label} · ${entries.length}` }));
    nodes.push(el('ul', { class: 'list' }, entries.map(allRow)));
  }
  $('allList').replaceChildren(...nodes);
}

function allRow(entry) {
  const { tab } = entry;
  const url = tabUrl(tab);
  let side;
  if (entry.protectedBy) {
    side = el('span', { class: 'reason', text: PROTECTION_LABELS[entry.protectedBy] });
  } else if (entry.due) {
    side = el('span', { class: 'when due', text: 'Due', title: 'Closes at the next check' });
  } else {
    side = el('span', {
      class: 'when',
      text: `in ${formatDuration(entry.timeLeft)}`,
      title: `Closes around ${new Date(Date.now() + entry.timeLeft).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`,
    });
  }
  return el('li', { class: 'row', 'data-tab-id': String(tab.id) }, [
    el(
      'button',
      {
        class: 'row-main',
        type: 'button',
        title: `Switch to this tab\n${url}`,
        onclick: () => switchToTab(tab),
      },
      [
        faviconEl(tab.favIconUrl, url),
        el('span', { class: 'row-text' }, [
          el('div', { class: 'row-title', text: tab.title || url }),
          el('div', { class: 'row-meta', text: `${siteOf(url)} · opened ${formatAgo(Math.max(0, entry.age))}` }),
        ]),
      ]
    ),
    side,
  ]);
}

/* ---------- Actions ---------- */

async function switchToTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  window.close();
}

async function keepTab(tab) {
  await send('keepTabs', { tabIds: [tab.id] });
  showToast(`Kept for another ${formatDays(state.settings.days)}`);
  await load();
}

async function keepAll() {
  const tabIds = state.due.map((e) => e.tab.id);
  await send('keepTabs', { tabIds });
  showToast(`Kept ${plural(tabIds.length, 'tab', 'tabs')} for another ${formatDays(state.settings.days)}`);
  await load();
}

async function closeNow() {
  const button = $('closeNow');
  button.disabled = true;
  try {
    const result = await send('closeNow');
    await load();
    if (result.closed) {
      showToast(`Closed ${plural(result.closed, 'tab', 'tabs')}`, {
        actionLabel: 'Undo',
        onAction: () => restore(result.entryIds),
      });
    } else {
      showToast('Nothing to close');
    }
  } catch (error) {
    showToast(`Could not close tabs: ${error.message}`);
    button.disabled = false;
  }
}

async function restore(ids, title) {
  try {
    const result = await send('restore', { ids });
    await load();
    if (result.failed.length) showToast(`Could not reopen ${plural(result.failed.length, 'tab', 'tabs')}`);
    else if (ids.length === 1 && title) showToast(`Reopened "${title}"`);
    else showToast(`Reopened ${plural(result.restored, 'tab', 'tabs')}`);
  } catch (error) {
    showToast(`Could not reopen: ${error.message}`);
  }
}

async function clearList() {
  const previous = state.closed;
  await send('clearClosed');
  await load();
  showToast(`Cleared ${plural(previous.length, 'entry', 'entries')}`, {
    actionLabel: 'Undo',
    onAction: async () => {
      await send('putBackClosed', { entries: previous });
      await load();
    },
  });
}

async function togglePause() {
  const settings = { ...state.settings, paused: !state.settings.paused };
  await saveSettings(settings);
  await load();
  showToast(settings.paused ? 'Paused. No tabs close automatically.' : 'Resumed');
}

function setView(view) {
  state.view = view;
  renderTabs();
}

/* ---------- Wiring ---------- */

function init() {
  $('openSettings').append(icon('settings'));
  $('openSettings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('openSetup').addEventListener('click', async () => {
    await chrome.tabs.create({ url: SETUP_PAGE });
    window.close();
  });
  $('pauseBtn').addEventListener('click', togglePause);
  $('closeNow').addEventListener('click', closeNow);
  $('keepAll').addEventListener('click', keepAll);
  $('clearList').addEventListener('click', clearList);
  $('searchBox').prepend(icon('search'));
  $('search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderClosed();
  });
  for (const view of VIEWS) $(`tab-${view}`).addEventListener('click', () => setView(view));
  document.querySelector('.seg').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const step = e.key === 'ArrowRight' ? 1 : -1;
    setView(VIEWS[(VIEWS.indexOf(state.view) + step + VIEWS.length) % VIEWS.length]);
    $(`tab-${state.view}`).focus();
  });

  // After every check (lastCheck), the next one is CHECK_PERIOD_MINUTES later, also when it closed nothing.
  chrome.storage.onChanged.addListener((changes, area) => {
    const watched = ['closed', 'setupDone', 'held', 'lastCheck'];
    if (area === 'sync' || watched.some((key) => key in changes)) scheduleReload();
  });
  for (const event of [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onUpdated, chrome.tabs.onActivated]) {
    event.addListener(scheduleReload);
  }
}

(async () => {
  init();
  // Read before popupOpened resets it.
  const { unseenClosed = 0 } = await chrome.storage.local.get('unseenClosed');
  send('popupOpened').catch(() => {});
  await load();
  // Tabs waiting for an OK come first, then tabs closed automatically since the popup was last
  // opened. A stored hold whose tabs are no longer due does not count (heldActive).
  if (!heldActive() && unseenClosed > 0) setView('closed');
})();
