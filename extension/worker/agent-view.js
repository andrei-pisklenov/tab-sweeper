/*
 * Tab addresses and titles as agents get them: without query string, fragment and user:password@
 * unless an agent asks for full URLs, also when a title shows the address. Constitution III;
 * part of specs/003-agent-bridge (research R10 and R15).
 */
'use strict';

// view-source: shows another address, which the URL parser leaves as one opaque path.
const VIEW_SOURCE = 'view-source:';

/**
 * A URL as agents get it: without query string, fragment and user:password@, which often hold
 * tokens or session IDs, unless `full` is set. Long URLs (data: URLs, for example) are cut. The
 * address inside a view-source: address gets the same rules.
 */
function agentUrl(url, full = false) {
  const MAX = 500;
  const cut = (s) => (s.length > MAX ? s.slice(0, MAX) + '…' : s);
  if (full) return cut(url);
  if (String(url).startsWith(VIEW_SOURCE)) return cut(VIEW_SOURCE + agentUrl(url.slice(VIEW_SOURCE.length)));
  try {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return u.protocol + '…';
    u.search = '';
    u.hash = '';
    u.username = '';
    u.password = '';
    return cut(u.href);
  } catch {
    return cut(String(url || '').split(/[?#]/)[0]);
  }
}

// Titles for agents are cut at this length: a page can set a title of any length.
const MAX_TITLE_LENGTH = 300;

/** A title cut to MAX_TITLE_LENGTH characters, with "…" when it was longer. */
function truncateTitle(title) {
  const s = String(title || '');
  return s.length > MAX_TITLE_LENGTH ? s.slice(0, MAX_TITLE_LENGTH) + '…' : s;
}

// Chromium wraps a displayed address that has right-to-left letters in direction marks.
const DIRECTION_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Decodes every percent-escape that can be decoded; leaves the others as they are. */
function decodeEscapes(s) {
  return s.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-9a-f]{2})/gi, (escape, hex) => (parseInt(hex, 16) < 0x80 ? String.fromCharCode(parseInt(hex, 16)) : escape));
    }
  });
}

/**
 * True when a title shows the tab's address and would give away what agentUrl() leaves out.
 * Chromium titles a page without <title> with the address as it displays it: without scheme,
 * user:password@ and "www." (a file shows only its name), with some percent-escapes decoded and
 * others not, and cut in the middle beyond 4,096 characters. Both sides are compared with every
 * escape decoded. The title counts as the address when the address has a query or fragment and
 * the title is the URL, starts with the host, contains the query, the fragment, one of the query's
 * key=value pairs or its start ("?key="), or ends like the address. For a view-source: address,
 * title and address are compared without that prefix.
 */
function titleIsAddress(title, url) {
  if (title === url) return true;
  // Every check below sees the title without the direction marks around a displayed address.
  const plain = title.replace(DIRECTION_MARKS, '');
  if (url.startsWith(VIEW_SOURCE)) {
    return titleIsAddress(plain.startsWith(VIEW_SOURCE) ? plain.slice(VIEW_SOURCE.length) : plain, url.slice(VIEW_SOURCE.length));
  }
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return plain.startsWith(u.protocol);
  if (u.search.length <= 1 && u.hash.length <= 1) return false;
  const t = decodeEscapes(plain);
  const host = u.hostname;
  if (host && (t.startsWith(host) || t.startsWith(host.replace(/^www\./, '')))) return true;
  const search = decodeEscapes(u.search);
  const hash = decodeEscapes(u.hash);
  const pairs = u.search.slice(1).split(/[&;]/).map(decodeEscapes).filter((pair) => pair.indexOf('=') > 0);
  const end = decodeEscapes(u.href).slice(-12);
  return (
    (search.length > 1 && t.includes(search)) ||
    (hash.length > 1 && t.includes(hash)) ||
    pairs.some((pair) => t.includes(pair)) ||
    (pairs.length > 0 && t.includes('?' + pairs[0].slice(0, pairs[0].indexOf('=') + 1))) ||
    (end.length === 12 && t.endsWith(end))
  );
}

/**
 * A title without what looks like a query or fragment of an address. This also catches an address
 * the tab had before, such as a login callback that removed its token from the address but not
 * from the title. Two rules:
 * - A title that starts like an address (no space before the first "?" or "#", and a "." or "/" in
 *   that part) is cut before that "?" or "#".
 * - Otherwise a title is cut before the first "?" or "#" whose word (up to the next space) holds a
 *   "=": a query after a path with a space ("call back?code=…"), on a host Chromium shows in
 *   Unicode, or after a file name without a dot ("README?token=…"). A real title that quotes such
 *   a query ("Parse ?a=1 in JS") loses it; that costs a few words and leaks nothing.
 */
function cutAddressTail(title) {
  const t = title.replace(DIRECTION_MARKS, '');
  const address = /^[^\s?#]*[./][^\s?#]*[?#]/.exec(t);
  if (address) return t.slice(0, address[0].length - 1);
  const query = /[?#]\S*=/.exec(t);
  return query ? t.slice(0, query.index).trimEnd() : title;
}

/**
 * A tab title as agents get it. A missing title, or one that is the address, becomes the address as
 * agents get it, so it leaves out what agentUrl() leaves out (unless the agent asked for full URLs).
 * So does a title that is nothing but a query once cut.
 */
function agentTabTitle(title, url, fullUrls = false) {
  const t = String(title || '');
  if (fullUrls) return truncateTitle(t || url);
  if (!t || titleIsAddress(t, url)) return truncateTitle(agentUrl(url));
  return truncateTitle(cutAddressTail(t) || agentUrl(url));
}
