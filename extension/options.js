/*
 * One page, two modes:
 * - setup (first run, until it is completed): pick the settings, review the tabs that would close
 *   right away, uncheck the ones to keep, then turn the extension on. Nothing closes before that.
 * - settings: the same form with Save, plus a live preview of what the settings would close.
 */
'use strict';

const MAX_DAYS = 3650;
const SHORTCUTS_URL = 'chrome://extensions/shortcuts';

const page = {
  mode: 'settings',
  saved: null,
  due: [],
  unchecked: new Set(),
  nextAt: null,
  justSaved: false,
  // This page's own tab, never offered for closing (looked up once).
  selfTabId: null,
  // How much later than now the preview evaluates (the next check); rows still say "ago" from now.
  ageShift: 0,
  // Tabs an automatic check held back for an OK (chrome.storage.local "held"), or null.
  held: null,
};

/* ---------- Form state ---------- */

function daysValue() {
  const raw = $('days').value.trim();
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) && n > 0 && n <= MAX_DAYS ? n : null;
}

function confirmAboveValue() {
  const raw = $('confirmAbove').value.trim();
  const n = Number(raw);
  return raw !== '' && Number.isInteger(n) && n >= 1 && n <= MAX_CONFIRM_ABOVE ? n : null;
}

/** The days are valid, and so is the tab count when the large-batch guard is on. */
function isValid() {
  return daysValue() != null && (!$('confirmLarge').checked || confirmAboveValue() != null);
}

function readDraft() {
  return {
    days: daysValue() ?? page.saved.days,
    whitelist: parseDomainList($('whitelist').value),
    keepAudible: $('keepAudible').checked,
    keepGrouped: $('keepGrouped').checked,
    confirmLarge: $('confirmLarge').checked,
    confirmAbove: confirmAboveValue() ?? page.saved.confirmAbove,
    paused: page.mode === 'settings' ? $('paused').checked : false,
    agentAccess: page.mode === 'settings' ? $('agentAccess').checked : page.saved.agentAccess,
  };
}

// How each setting goes into its form field.
const FIELDS = {
  days: (v) => ($('days').value = String(v)),
  whitelist: (v) => ($('whitelist').value = v.join('\n')),
  keepAudible: (v) => ($('keepAudible').checked = v),
  keepGrouped: (v) => ($('keepGrouped').checked = v),
  confirmLarge: (v) => ($('confirmLarge').checked = v),
  confirmAbove: (v) => ($('confirmAbove').value = String(v)),
  paused: (v) => ($('paused').checked = v),
  agentAccess: (v) => ($('agentAccess').checked = v),
};

/** Puts the settings into the form fields, all of them or only the named ones. */
function fill(settings, keys = Object.keys(FIELDS)) {
  for (const key of keys) FIELDS[key](settings[key]);
}

/**
 * Settings saved outside this page (Pause in the popup, a sync from another device) become the
 * saved state. Only the fields the user has not changed here take the new values: unsaved edits
 * stay as typed, and so does a number that is not valid yet.
 */
function takeStoredSettings(stored) {
  const draft = normalizeSettings(readDraft());
  const edited = (key) =>
    JSON.stringify(draft[key]) !== JSON.stringify(page.saved[key]) ||
    (key === 'days' && daysValue() == null) ||
    (key === 'confirmAbove' && confirmAboveValue() == null);
  const untouched = Object.keys(FIELDS).filter((key) => !edited(key));
  page.saved = stored;
  fill(stored, untouched);
  onFormChange();
}

function isDirty() {
  if (!isValid()) return true;
  return JSON.stringify(normalizeSettings(readDraft())) !== JSON.stringify(page.saved);
}

/* ---------- Rendering ---------- */

function renderDays() {
  const days = daysValue();
  for (const chip of document.querySelectorAll('.chip')) {
    chip.setAttribute('aria-pressed', String(days != null && Number(chip.dataset.days) === days));
  }
  const input = $('days');
  const error = $('daysError');
  const hint = $('daysHint');
  if (days == null) {
    input.setAttribute('aria-invalid', 'true');
    error.hidden = false;
    error.textContent = `Enter a number of days greater than 0 (up to ${MAX_DAYS}), for example 7 or 0.5.`;
    hint.hidden = true;
    return;
  }
  input.removeAttribute('aria-invalid');
  error.hidden = true;
  hint.hidden = false;
  hint.textContent = `A tab closes ${describeDays(days)} after you last opened it. Checks run every ${CHECK_PERIOD_MINUTES} minutes and when Chrome starts.`;
}

function renderConfirm() {
  const on = $('confirmLarge').checked;
  const input = $('confirmAbove');
  const error = $('confirmError');
  input.disabled = !on;
  const invalid = on && confirmAboveValue() == null;
  if (invalid) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  error.hidden = !invalid;
  error.textContent = invalid ? `Enter a whole number of tabs from 1 to ${MAX_CONFIRM_ABOVE}, for example 10.` : '';
}

function renderPreview() {
  const days = daysValue();
  const list = $('previewList');
  const empty = $('previewEmpty');
  const toggleAll = $('toggleAll');
  const n = page.due.length;
  const setup = page.mode === 'setup';

  if (days == null) {
    $('previewIntro').textContent = 'Enter a valid number of days to see which tabs would close.';
    list.replaceChildren();
    empty.hidden = true;
    toggleAll.hidden = true;
    return;
  }

  const limit = formatDays(days);
  // The next automatic check holds the tabs instead when the large-batch guard asks first (FR-036).
  const paused = !setup && $('paused').checked;
  const asks = !setup && !paused && needsConfirmation(n, normalizeSettings(readDraft()), page.held);
  $('previewTitle').textContent = setup ? 'Review what closes now' : asks ? 'Due at the next check' : 'Would close at the next check';
  if (setup) {
    $('previewIntro').textContent = n
      ? `${plural(n, 'tab has', 'tabs have')} not been opened for ${limit}. They close when you turn Tab Sweeper on. ` +
        `Uncheck the ones you want to keep: they get a fresh ${limit}.`
      : '';
  } else {
    const when = page.nextAt ? ` at ${formatClock(page.nextAt)}` : '';
    const note = paused
      ? ' Auto-closing is paused, so nothing closes until you resume.'
      : asks
        ? ' They would not close then: they would wait for your OK in the toolbar popup.'
        : '';
    $('previewIntro').textContent = !n
      ? ''
      : asks
        ? `With these settings, ${plural(n, 'tab', 'tabs')} would be due at the next check${when}.${note}`
        : `With these settings, ${plural(n, 'tab', 'tabs')} would close at the next check${when}.${note}`;
  }

  empty.hidden = n > 0;
  empty.replaceChildren(
    icon('check'),
    setup
      ? `No open tab has gone unopened for ${limit}. Nothing would close right now.`
      : `No open tab will have gone unopened for ${limit} by the next check. Nothing would close then.`
  );

  toggleAll.hidden = !setup || n === 0;
  const allChecked = page.due.every((e) => !page.unchecked.has(e.tab.id));
  toggleAll.textContent = allChecked ? 'Keep all' : 'Close all';

  list.replaceChildren(...page.due.map((entry) => (setup ? setupRow(entry) : settingsRow(entry))));
}

function rowText(entry) {
  const url = tabUrl(entry.tab);
  return el('span', { class: 'row-text' }, [
    el('div', { class: 'row-title', text: entry.tab.title || url }),
    el('div', { class: 'row-meta', text: `${siteOf(url)} · last opened ${formatAgo(Math.max(0, entry.age - page.ageShift))}` }),
  ]);
}

function keepSiteButton(entry) {
  const url = tabUrl(entry.tab);
  const host = /^https?:/i.test(url) ? hostOf(url) : '';
  if (!host) return null;
  const domain = host.replace(/^www\./, '');
  return el('button', {
    class: 'btn btn-ghost btn-sm',
    type: 'button',
    text: 'Always keep site',
    title: `Add ${domain} to the sites that always stay open`,
    onclick: () => addSite(domain),
  });
}

function setupRow(entry) {
  const { tab } = entry;
  const id = `close-${tab.id}`;
  const checked = !page.unchecked.has(tab.id);
  const checkbox = el('input', {
    type: 'checkbox',
    id,
    checked,
    'aria-label': `Close ${tab.title || tabUrl(tab)}`,
    onchange: (e) => {
      if (e.target.checked) page.unchecked.delete(tab.id);
      else page.unchecked.add(tab.id);
      renderPreview();
      renderBar();
      document.getElementById(id)?.focus();
    },
  });
  return el('li', { class: `row${checked ? '' : ' kept'}`, 'data-tab-id': String(tab.id) }, [
    checkbox,
    el('label', { class: 'row-main', for: id, title: tabUrl(tab) }, [faviconEl(tab.favIconUrl, tabUrl(tab)), rowText(entry)]),
    el('div', { class: 'row-actions' }, [keepSiteButton(entry)]),
  ]);
}

function settingsRow(entry) {
  const { tab } = entry;
  return el('li', { class: 'row', 'data-tab-id': String(tab.id) }, [
    el('div', { class: 'row-main', title: tabUrl(tab) }, [faviconEl(tab.favIconUrl, tabUrl(tab)), rowText(entry)]),
    el('div', { class: 'row-actions' }, [
      el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: 'Keep',
        title: 'Keep this tab and restart its countdown',
        onclick: async () => {
          await send('keepTabs', { tabIds: [tab.id] });
          showToast(`Kept "${tab.title || tabUrl(tab)}" for another ${formatDays(daysValue() ?? page.saved.days)}`);
          await refreshPreview();
        },
      }),
      keepSiteButton(entry),
    ]),
  ]);
}

function renderBar() {
  const primary = $('primary');
  const status = $('barStatus');
  const valid = isValid();
  status.className = 'bar-status';
  if (page.mode === 'setup') {
    const toClose = page.due.filter((e) => !page.unchecked.has(e.tab.id)).length;
    primary.textContent = toClose ? `Turn on and close ${plural(toClose, 'tab', 'tabs')}` : 'Turn on Tab Sweeper';
    primary.disabled = !valid;
    status.textContent = 'Nothing closes until you click the button.';
    return;
  }
  const dirty = isDirty();
  primary.textContent = 'Save changes';
  primary.disabled = !dirty || !valid;
  if (!valid) {
    status.textContent = daysValue() == null ? 'Fix the number of days to save.' : 'Fix the number of tabs to save.';
    status.classList.add('dirty');
  } else if (dirty) {
    status.textContent = 'Unsaved changes';
    status.classList.add('dirty');
    page.justSaved = false;
  } else {
    status.textContent = page.justSaved ? 'Saved' : 'All changes saved';
    if (page.justSaved) status.classList.add('saved');
  }
}

/* ---------- Data ---------- */

let previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => refreshPreview().catch(console.error), 150);
}

async function refreshPreview() {
  if (daysValue() != null) {
    page.selfTabId ??= (await chrome.tabs.getCurrent())?.id ?? -1;
    // The setup closes tabs right away; the settings page shows what the next check would close.
    // The alarm is read every time: a check may have run since the page opened.
    if (page.mode === 'settings') {
      const [alarm, { held = null }] = await Promise.all([chrome.alarms.get(CHECK_ALARM), chrome.storage.local.get('held')]);
      page.nextAt = alarm ? alarm.scheduledTime : null;
      page.held = held;
    }
    const now = Date.now();
    const at = page.mode === 'settings' && page.nextAt ? Math.max(page.nextAt, now) : undefined;
    // Rows say how long ago a tab was opened as of now, not as of the next check.
    page.ageShift = at != null ? at - now : 0;
    page.due = (await computeDueTabs(normalizeSettings(readDraft()), { at })).filter((e) => e.tab.id !== page.selfTabId);
    // page.unchecked keeps tabs that left the preview (another preset, for example), so they are
    // still unchecked when they come back; only tabs in page.due are closed or kept.
  } else {
    page.due = [];
  }
  renderPreview();
  renderBar();
}

function onFormChange() {
  renderDays();
  renderConfirm();
  renderBar();
  schedulePreview();
}

/* ---------- Actions ---------- */

function addSite(domain) {
  const lines = $('whitelist').value.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!parseDomainList(lines.join('\n')).includes(domain)) lines.push(domain);
  $('whitelist').value = lines.join('\n');
  onFormChange();
  showToast(page.mode === 'settings' ? `Added ${domain}. Save to apply.` : `Added ${domain} to the sites to keep`);
}

async function save() {
  const saved = await saveSettings(readDraft());
  page.saved = saved;
  fill(saved);
  page.justSaved = true;
  renderDays();
  renderConfirm();
  renderBar();
  await refreshPreview();
  showToast('Settings saved');
}

async function finishSetup() {
  const primary = $('primary');
  primary.disabled = true;
  try {
    await saveSettings(readDraft());
    const closeTabIds = page.due.filter((e) => !page.unchecked.has(e.tab.id)).map((e) => e.tab.id);
    const keepTabIds = page.due.filter((e) => page.unchecked.has(e.tab.id)).map((e) => e.tab.id);
    const result = await send('completeSetup', { closeTabIds, keepTabIds });
    showDone(result);
  } catch (error) {
    primary.disabled = false;
    showToast(`Could not finish the setup: ${error.message}`);
  }
}

function showDone(result) {
  $('form').hidden = true;
  $('bar').hidden = true;
  $('pageTitle').textContent = "You're all set";
  $('pageIntro').textContent = '';
  const days = formatDays(daysValue() ?? DEFAULT_SETTINGS.days);
  $('doneText').textContent = result.closed
    ? `Closed ${plural(result.closed, 'tab', 'tabs')}. From now on, tabs you haven't opened for ${days} close automatically. ` +
      'To bring one back, click the Tab Sweeper icon in the toolbar and open "Closed".'
    : `Nothing was closed. From now on, tabs you haven't opened for ${days} close automatically. ` +
      'Closed tabs go to "Closed" in the toolbar popup.';
  const undo = $('undoSetup');
  undo.hidden = !result.closed;
  undo.textContent = `Reopen the ${plural(result.closed, 'tab', 'tabs')}`;
  undo.onclick = async () => {
    const r = await send('restore', { ids: result.entryIds });
    undo.hidden = true;
    showToast(`Reopened ${plural(r.restored, 'tab', 'tabs')}`);
  };
  $('done').hidden = false;
  $('finish').focus();
}

/* ---------- Init ---------- */

function ruleLabel(node, iconName, text) {
  node.replaceChildren(icon(iconName), text);
}

/** The bridge state the service worker keeps in chrome.storage.session (see worker/bridge.js). */
async function renderAgentStatus() {
  const { bridge } = await chrome.storage.session.get('bridge');
  const state = bridge ? bridge.state : 'connecting';
  const node = $('agentStatus');
  node.dataset.state = state;
  const text = {
    connected: ['Connected. Agents can use it now.'],
    connecting: ['Connecting…'],
    off: ['Off. Agents can neither see nor close tabs.'],
    'not-installed': [
      'Not set up on this computer. In the tab-sweeper folder, run ',
      el('code', { text: 'yarn agent:install' }),
      ' once, then come back to this page.',
    ],
    error: [`Not connected: ${(bridge && bridge.detail) || 'unknown error'}`],
  }[state] || [state];
  node.replaceChildren(...text);
}

async function renderShortcut() {
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find((c) => c.name === '_execute_action')?.shortcut;
  $('shortcutText').replaceChildren(
    ...(shortcut
      ? [el('kbd', { text: shortcut }), ' opens the Tab Sweeper popup from any tab.']
      : ['No shortcut is set. Chrome skips the default one when another extension already uses it.'])
  );
  $('editShortcut').textContent = shortcut ? 'Change' : 'Set shortcut';
}

async function init() {
  const [settings, { setupDone }, alarm] = await Promise.all([
    getSettings(),
    chrome.storage.local.get('setupDone'),
    chrome.alarms.get(CHECK_ALARM),
  ]);
  page.mode = setupDone ? 'settings' : 'setup';
  page.saved = settings;
  // Shown on the setup page too: loading the wrong folder happens when installing.
  $('sourceWarning').hidden = isReleaseCopy();
  page.nextAt = alarm ? alarm.scheduledTime : null;
  document.body.classList.add(`mode-${page.mode}`);

  if (page.mode === 'setup') {
    document.title = 'Set up Tab Sweeper';
    $('pageTitle').textContent = 'Welcome to Tab Sweeper';
    $('pageIntro').textContent =
      "Tab Sweeper closes tabs you haven't opened for a while. Every closed tab goes to a restore list in the " +
      'toolbar popup, so you can bring it back with one click. Pick your settings, then review what would close right away.';
  } else {
    document.title = 'Tab Sweeper settings';
    $('pageTitle').textContent = 'Tab Sweeper settings';
    $('pageIntro').textContent = `Changes apply from the next check. Checks run every ${CHECK_PERIOD_MINUTES} minutes and when Chrome starts.`;
  }

  ruleLabel($('rulePinned').querySelector('.rule-label'), 'pin', 'Pinned tabs');
  ruleLabel($('ruleActive').querySelector('.rule-label'), 'eye', 'The tab you are on in each window');
  ruleLabel($('ruleAudio'), 'volume', 'Tabs playing audio');
  ruleLabel($('ruleGroups'), 'layers', 'Tabs in tab groups');
  $('previewList').after(el('div', { id: 'previewEmpty', class: 'preview-empty', hidden: true }));
  document.querySelector('.done-icon').append(icon('check'));

  fill(settings);
  renderDays();
  renderConfirm();
  if (page.mode === 'settings') {
    $('versionText').textContent = `Tab Sweeper ${chrome.runtime.getManifest().version}`;
    await renderShortcut();
    $('editShortcut').addEventListener('click', () => chrome.tabs.create({ url: SHORTCUTS_URL }));
    window.addEventListener('focus', () => renderShortcut().catch(console.error));
    // Coming back from the terminal after yarn agent:install connects right away.
    const connectBridge = () => chrome.runtime.sendMessage({ type: 'connectBridge' }).catch(() => {});
    await renderAgentStatus();
    connectBridge();
    window.addEventListener('focus', connectBridge);
    chrome.storage.session.onChanged.addListener((changes) => {
      if ('bridge' in changes) renderAgentStatus().catch(console.error);
    });
  }

  for (const chip of document.querySelectorAll('.chip')) {
    chip.addEventListener('click', () => {
      $('days').value = chip.dataset.days;
      onFormChange();
    });
  }
  for (const id of ['days', 'whitelist', 'keepAudible', 'keepGrouped', 'confirmLarge', 'confirmAbove', 'paused', 'agentAccess']) {
    $(id).addEventListener('input', onFormChange);
    $(id).addEventListener('change', onFormChange);
  }
  $('toggleAll').addEventListener('click', () => {
    // Only the tabs in the preview change; tabs another preset hides keep their state.
    const allChecked = page.due.every((e) => !page.unchecked.has(e.tab.id));
    for (const { tab } of page.due) {
      if (allChecked) page.unchecked.add(tab.id);
      else page.unchecked.delete(tab.id);
    }
    renderPreview();
    renderBar();
  });
  // Only a click on the button turns the extension on (setup) or saves (settings). The form has no
  // submit button and two number fields, so Enter never submits it (research R6); the submit
  // handler below only keeps a submit from reloading the page.
  $('primary').addEventListener('click', async () => {
    if (!isValid()) {
      $(daysValue() == null ? 'days' : 'confirmAbove').focus();
      return;
    }
    if (page.mode === 'setup') await finishSetup();
    else if (isDirty()) await save();
  });
  $('form').addEventListener('submit', (e) => e.preventDefault());
  $('finish').addEventListener('click', async () => {
    const tab = await chrome.tabs.getCurrent();
    if (tab) chrome.tabs.remove(tab.id);
    else window.close();
  });
  window.addEventListener('beforeunload', (e) => {
    if (page.mode === 'settings' && !$('form').hidden && isDirty()) e.preventDefault();
  });
  for (const event of [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onActivated]) {
    event.addListener(schedulePreview);
  }
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.url || info.title || info.pinned != null || info.audible != null || info.groupId != null) schedulePreview();
  });
  // After a check the next one is CHECK_PERIOD_MINUTES later, so the preview moves with it. Keep
  // and the popup can also start or end a hold without a check.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('lastCheck' in changes || 'held' in changes)) schedulePreview();
    if (area === 'sync' && 'settings' in changes && page.mode === 'settings') takeStoredSettings(normalizeSettings(changes.settings.newValue));
  });

  $('form').hidden = false;
  $('bar').hidden = false;
  await refreshPreview();
}

init().catch((error) => {
  console.error(error);
  showToast(`Something went wrong: ${error.message}`);
});
