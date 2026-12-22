/*
 * Shared logic for the service worker (via importScripts) and the extension pages (via <script>).
 * Plain script, no modules, no dependencies.
 *
 * How "last opened" is worked out (see specs/001-tab-auto-close/research.md for the restart test
 * behind it):
 * - Chrome's tab.lastAccessed survives a restart for tabs that were activated at least once, but for
 *   tabs that were never activated (opened in the background) and for each window's active tab it is
 *   reset to the time of the session restore.
 * - So the extension also stores its own timestamp per URL in chrome.storage.local ("t:<url>"):
 *   the time the tab was last activated, or the time the URL first showed up in a background tab.
 * - If lastAccessed falls into the restore window of the current browser session it is treated as
 *   reset and the stored timestamp is used. Otherwise the later of the two values wins, so a mistake
 *   keeps a tab open longer instead of closing it too early.
 */
'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_ALARM = 'check';
const CHECK_PERIOD_MINUTES = 30;
// The first-run setup: the settings page in setup mode.
const SETUP_PAGE = 'options.html?setup=1';
const MAX_CLOSED_ENTRIES = 200;
const TRACK_PREFIX = 't:';
const MAX_FAVICON_URL_LENGTH = 8192;
// lastAccessed values this close to the browser start are treated as "reset by session restore".
const RESTORE_WINDOW_BEFORE_MS = 2 * 60 * 1000;
const RESTORE_WINDOW_AFTER_MS = 30 * 1000;
// Tracking entries for URLs that are no longer open are pruned, but never right after a start,
// when session restore may still be bringing tabs back.
const PRUNE_GRACE_AFTER_START_MS = 10 * 60 * 1000;
const TAB_GROUP_ID_NONE = -1;
// Large-batch guard: an automatic check that would close more tabs than this waits for an OK.
const MAX_CONFIRM_ABOVE = 999;

const DEFAULT_SETTINGS = Object.freeze({
  days: 7,
  whitelist: [],
  keepAudible: true,
  keepGrouped: true,
  confirmLarge: true,
  confirmAbove: 10,
  paused: false,
  // AI agents (Claude Code, Codex) may list and close tabs through the native bridge, see agent/.
  agentAccess: true,
});

/* ---------- Release copy or source folder ---------- */

// yarn release gives the copy in release/extension a four-part version (1.3.0.2); the source
// folder extension/ always has three parts (the release script refuses anything else). A copy
// loaded from the source folder never reloads itself, see checkForRelease in worker/release.js.
function isReleaseCopy(version = chrome.runtime.getManifest().version) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(version);
}

/* ---------- Settings ---------- */

function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  const days = Number(s.days);
  const confirmAbove = Number(s.confirmAbove);
  const whitelist = Array.isArray(s.whitelist) ? s.whitelist : parseDomainList(String(s.whitelist || ''));
  return {
    days: Number.isFinite(days) && days > 0 ? days : DEFAULT_SETTINGS.days,
    whitelist: [...new Set(whitelist.map(normalizeDomain).filter(Boolean))],
    keepAudible: s.keepAudible !== false,
    keepGrouped: s.keepGrouped !== false,
    confirmLarge: s.confirmLarge !== false,
    confirmAbove:
      Number.isInteger(confirmAbove) && confirmAbove >= 1 && confirmAbove <= MAX_CONFIRM_ABOVE
        ? confirmAbove
        : DEFAULT_SETTINGS.confirmAbove,
    paused: s.paused === true,
    agentAccess: s.agentAccess !== false,
  };
}

async function getSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  return normalizeSettings(settings);
}

async function saveSettings(settings) {
  const normalized = normalizeSettings(settings);
  await chrome.storage.sync.set({ settings: normalized });
  return normalized;
}

/* ---------- Domains ---------- */

/** "https://www.Example.com:8080/path" -> "example.com", "*.atlassian.net" -> "atlassian.net". */
function normalizeDomain(input) {
  let d = String(input || '').trim().toLowerCase();
  if (!d || d.startsWith('#')) return '';
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  d = d.replace(/^[^/@]*@/, '');
  d = d.split(/[/?#\s]/)[0];
  if (!d.startsWith('[')) d = d.replace(/:\d*$/, '');
  d = d.replace(/^\*\./, '').replace(/^\.+/, '').replace(/\.+$/, '');
  d = d.replace(/^www\./, '');
  return d;
}

/** One domain per line or comma; a line that starts with "#" is a comment, commas included. */
function parseDomainList(text) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .flatMap((line) => line.split(','))
    .map(normalizeDomain)
    .filter(Boolean);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Display name for a URL: the host without "www.", "Tab Sweeper" for its own pages, else the scheme. */
function siteOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'chrome-extension:') {
      return u.host === chrome.runtime.id ? 'Tab Sweeper' : 'Extension';
    }
    if (u.hostname) return u.hostname.toLowerCase().replace(/^www\./, '');
    return u.protocol.replace(/:$/, '');
  } catch {
    return '';
  }
}

/** True if host is one of the domains or a subdomain of one ("atlassian.net" keeps "yourteam.atlassian.net"). */
function matchesDomainList(host, domains) {
  if (!host) return false;
  host = host.toLowerCase().replace(/\.$/, '');
  return domains.some((d) => host === d || host.endsWith('.' + d));
}

/* ---------- Tracking state ---------- */

function tabUrl(tab) {
  return tab.url || tab.pendingUrl || '';
}

function trackKey(url) {
  return TRACK_PREFIX + url;
}

/** Reads everything the decision needs from chrome.storage.local in one call. */
async function loadContext() {
  const all = await chrome.storage.local.get(null);
  const track = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(TRACK_PREFIX) && typeof value === 'number') track[key.slice(TRACK_PREFIX.length)] = value;
  }
  const realNow = Date.now();
  // Test-only, never set by the UI: testTimeOffsetMs shifts "now" forward so tests do not have to
  // wait days; testNowMs stops "now" at a fixed time, so a test's own speed cannot change what is
  // due. `offset` is the shift either way, for times computed from the real clock (the next check).
  const now = typeof all.testNowMs === 'number' ? all.testNowMs : realNow + (Number(all.testTimeOffsetMs) || 0);
  return {
    track,
    startupAt: typeof all.startupAt === 'number' ? all.startupAt : null,
    setupDone: all.setupDone === true,
    offset: now - realNow,
    realNow,
    now,
  };
}

/** lastAccessed close to the start of this browser session was most likely reset by session restore. */
function isRestoreReset(lastAccessed, startupAt) {
  return (
    startupAt != null &&
    lastAccessed >= startupAt - RESTORE_WINDOW_BEFORE_MS &&
    lastAccessed <= startupAt + RESTORE_WINDOW_AFTER_MS
  );
}

/** Best estimate of when the tab was last opened (activated), in ms since the epoch. */
function lastOpenedAt(tab, ctx) {
  const tracked = ctx.track[tabUrl(tab)];
  const la = typeof tab.lastAccessed === 'number' ? tab.lastAccessed : null;
  if (la == null) return tracked ?? ctx.realNow;
  if (tracked == null) return la;
  if (isRestoreReset(la, ctx.startupAt)) return tracked;
  return Math.max(la, tracked);
}

/**
 * Why a tab is never closed, or null if it is subject to the age rule.
 * Pinned and active tabs are fixed rules, the rest come from the settings.
 */
function protectionReason(tab, settings) {
  if (tab.pinned) return 'pinned';
  if (tab.active) return 'active';
  if (settings.keepAudible && tab.audible) return 'audio';
  if (settings.keepGrouped && typeof tab.groupId === 'number' && tab.groupId !== TAB_GROUP_ID_NONE) return 'group';
  if (matchesDomainList(hostOf(tabUrl(tab)), settings.whitelist)) return 'whitelist';
  return null;
}

/**
 * Evaluates all tabs. `at` is the (offset-adjusted) time to evaluate for, default "now";
 * the popup passes the time of the next check to count what will close then.
 */
function evaluateTabs(tabs, settings, ctx, at = ctx.now) {
  const limit = settings.days * DAY_MS;
  return tabs.map((tab) => {
    const lastOpened = lastOpenedAt(tab, ctx);
    const protectedBy = protectionReason(tab, settings);
    const age = at - lastOpened;
    return { tab, lastOpened, age, protectedBy, due: !protectedBy && age > limit };
  });
}

/** All open tabs, evaluated as if a check ran at `at` (default now). Each entry also has `timeLeft`. */
async function evaluateOpenTabs(settings, { at } = {}) {
  const [tabs, ctx] = await Promise.all([chrome.tabs.query({}), loadContext()]);
  const when = at != null ? at + ctx.offset : ctx.now;
  const limit = settings.days * DAY_MS;
  return evaluateTabs(tabs, settings, ctx, when).map((e) => ({ ...e, timeLeft: limit - e.age }));
}

/** Tabs that would close if a check ran at `at`, oldest first. */
async function computeDueTabs(settings, { at } = {}) {
  return (await evaluateOpenTabs(settings, { at }))
    .filter((e) => e.due)
    .sort((a, b) => a.lastOpened - b.lastOpened);
}

/** True if an automatic check closing `count` tabs has to wait for the user's OK. */
function needsConfirmation(count, settings, held) {
  return count > 0 && settings.confirmLarge && (held != null || count > settings.confirmAbove);
}

/** The order in which lists show tabs that are always kept, by protectionReason(). */
const PROTECTION_ORDER = Object.freeze(['active', 'pinned', 'audio', 'group', 'whitelist']);

/** Short labels for protectionReason(). */
const PROTECTION_LABELS = Object.freeze({
  pinned: 'Pinned',
  active: 'Active tab',
  audio: 'Playing audio',
  group: 'In a group',
  whitelist: 'Kept site',
});

/* ---------- Formatting (shared by the pages) ---------- */

function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = ms / 3600000;
  if (h < 48) return `${h < 10 ? trimNumber(Math.round(h * 10) / 10) : Math.round(h)} h`;
  const d = Math.round(ms / DAY_MS);
  return `${d} days`;
}

/** Exact length of a "days" setting for the settings helper text: 0.01 -> "14 min 24 s". */
function describeDays(days) {
  const total = Math.round(Number(days) * DAY_MS / 1000);
  if (!Number.isFinite(total) || total <= 0) return '';
  const parts = [];
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (d) parts.push(`${d} ${d === 1 ? 'day' : 'days'}`);
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (sec && !d) parts.push(`${sec} s`);
  return parts.join(' ');
}

function trimNumber(n) {
  return String(Math.round(n * 100) / 100);
}

function formatDays(days) {
  return `${trimNumber(days)} ${Number(days) === 1 ? 'day' : 'days'}`;
}

/** plural(3, 'tab', 'tabs') -> "3 tabs". */
function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "9 days ago", "3 h ago", "just now". */
function formatAgo(ms) {
  if (ms < 45 * 1000) return 'just now';
  return `${formatDuration(ms)} ago`;
}
