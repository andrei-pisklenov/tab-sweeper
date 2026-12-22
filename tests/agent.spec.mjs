// The agent bridge: agent/tabs.mjs talks to the extension through the native messaging host, as
// Claude Code or Codex would. Chrome runs with a minimal PATH, like Chrome started from the Dock.
import { test, expect, DAY, ROOT, installBridge, tabsCli, waitForBridge } from './fixtures.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const byId = (json) => Object.fromEntries(json.tabs.map((t) => [t.id, t]));

/** The first native messaging frame a host writes to stdout (hello or hostError). */
function firstFrame(host) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    host.stdout.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        resolve(JSON.parse(buffer.subarray(4, 4 + buffer.readUInt32LE(0)).toString()));
      }
    });
    host.on('exit', (code) => reject(new Error(`host exited with ${code}`)));
  });
}

test('agent URLs leave out query, fragment and credentials', async ({ ext }) => {
  const urls = await ext.eval(() =>
    [
      'https://user:secret@example.com/path?token=abc#frag',
      'file:///home/me/notes.html?x=1',
      'chrome://settings/privacy',
      'about:blank#x',
      'data:text/html,<h1>hi</h1>',
      'view-source:https://example.com/page?session=1',
      'view-source:http://user:pw@cred.test/x?q=1#frag',
      'view-source:data:text/html,<h1>hi</h1>',
    ].map((u) => agentUrl(u))
  );
  expect(urls).toEqual([
    'https://example.com/path',
    'file:///home/me/notes.html',
    'chrome://settings/privacy',
    'about:blank',
    'data:…',
    'view-source:https://example.com/page',
    'view-source:http://cred.test/x',
    'view-source:data:…',
  ]);
  expect(await ext.eval(() => agentUrl('https://example.com/a?b=1#c', true))).toBe('https://example.com/a?b=1#c');
});

test('agents list, close, keep and restore tabs through the CLI', async ({ bridgeExt: ext }, testInfo) => {
  test.setTimeout(60_000);
  await waitForBridge(ext.socket);
  // The launcher starts node by its full path, so the minimal PATH did not matter.
  expect(fs.readFileSync(testInfo.outputPath('launcher.sh'), 'utf8')).toContain(process.execPath);
  const manifest = JSON.parse(fs.readFileSync(path.join(testInfo.outputPath('profile'), 'NativeMessagingHosts', 'tab_sweeper.bridge.json'), 'utf8'));
  expect(manifest.allowed_origins).toEqual([`chrome-extension://${ext.id}/`]);

  // Before the setup is done, agents can look but nothing closes.
  const early = await ext.createTab('http://early.test/');
  let r = await tabsCli(ext.socket, 'close', String(early.id));
  expect(r.code).toBe(1);
  expect(r.stderr).toContain('not set up yet');
  expect(await ext.urls()).toContain('http://early.test/');

  await ext.skipSetup();
  // Closing the setup tab activated early.test; make the blank tab the active one again.
  await ext.eval(async () => {
    const [blank] = await chrome.tabs.query({ url: 'about:blank' });
    await chrome.tabs.update(blank.id, { active: true });
  });
  await ext.setSettings({ days: 7, whitelist: ['kept.test'] });
  const old = await ext.createTab('http://old.test/page?token=secret#part');
  const other = await ext.createTab('http://other.test/');
  const pinned = await ext.createTab('http://pinned.test/', { pinned: true });
  const keptSite = await ext.createTab('http://docs.kept.test/');

  // Nothing is old yet: tabs close later, protected ones are kept, and URLs come without the query.
  r = await tabsCli(ext.socket, 'list');
  expect(r.code).toBe(0);
  expect(r.json.rule).toEqual({ closeAfterDays: 7, paused: false, setupDone: true });
  let tabs = byId(r.json);
  expect(tabs[old.id]).toMatchObject({ status: 'later', url: 'http://old.test/page', closesIn: expect.stringMatching(/days$/) });
  expect(tabs[pinned.id]).toMatchObject({ status: 'kept', keptBecause: 'Pinned' });
  expect(tabs[keptSite.id]).toMatchObject({ status: 'kept', keptBecause: 'Kept site' });
  expect(r.json.tabs.filter((t) => t.keptBecause === 'Active tab')).toHaveLength(1);
  expect(r.stdout).not.toContain('secret');
  r = await tabsCli(ext.socket, 'list', '--full-urls');
  expect(byId(r.json)[old.id].url).toBe('http://old.test/page?token=secret#part');

  // An agent may close a tab that is not due; it goes to the restore list.
  r = await tabsCli(ext.socket, 'close', String(other.id));
  expect(r.json).toEqual({
    closed: [{ id: other.id, title: expect.any(String), url: 'http://other.test/', restoreId: expect.any(String) }],
    skipped: [],
  });
  const otherRestoreId = r.json.closed[0].restoreId;
  expect(await ext.urls()).not.toContain('http://other.test/');

  // Eight days later old.test and early.test are due. Pinned, active and kept tabs are refused.
  await ext.setOffset(8 * DAY);
  r = await tabsCli(ext.socket, 'list', '--due');
  expect(r.json.tabs.map((t) => t.url).sort()).toEqual(['http://early.test/', 'http://old.test/page']);
  expect(r.json.tabs.every((t) => t.status === 'due')).toBe(true);
  // The whole list: due tabs first (longest unused first), then later ones (least time left first),
  // then kept ones in the order Active tab, Pinned, Playing audio, In a group, Kept site. Each group
  // is ordered against the order the tabs were opened in: early was opened before old but counts as
  // opened later, and fresh2 has less time left than fresh.
  const fresh = await ext.createTab('http://fresh.test/');
  const fresh2 = await ext.createTab('http://fresh2.test/');
  await ext.eval(
    (now) =>
      chrome.storage.local.set({
        't:http://early.test/': now + 30 * 60 * 1000,
        't:http://fresh.test/': now + 8 * 24 * 60 * 60 * 1000,
        't:http://fresh2.test/': now + 7 * 24 * 60 * 60 * 1000,
      }),
    Date.now()
  );
  r = await tabsCli(ext.socket, 'list');
  expect(r.json.tabs.map((t) => [t.status, t.url, t.keptBecause])).toEqual([
    ['due', 'http://old.test/page', undefined],
    ['due', 'http://early.test/', undefined],
    ['later', 'http://fresh2.test/', undefined],
    ['later', 'http://fresh.test/', undefined],
    ['kept', 'about:blank', 'Active tab'],
    ['kept', 'http://pinned.test/', 'Pinned'],
    ['kept', 'http://docs.kept.test/', 'Kept site'],
  ]);
  expect(r.json.tabs[0]).toMatchObject({ id: old.id, window: old.windowId, lastOpened: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), unusedFor: '8 days' });
  expect(byId(r.json)[fresh2.id]).toMatchObject({ closesIn: '6 days' });
  expect(byId(r.json)[fresh.id]).toMatchObject({ closesIn: '7 days' });
  const active = (await ext.tabs()).find((t) => t.active);
  r = await tabsCli(ext.socket, 'close', String(old.id), String(pinned.id), String(keptSite.id), String(active.id), '999999');
  expect(r.code).toBe(0);
  expect(r.json.closed.map((c) => c.id)).toEqual([old.id]);
  expect(Object.fromEntries(r.json.skipped.map((s) => [s.id, s.reason]))).toEqual({
    [pinned.id]: 'Pinned: always kept.',
    [keptSite.id]: 'Kept site: always kept.',
    [active.id]: 'Active tab: always kept.',
    999999: 'No open tab has this ID.',
  });
  expect(await ext.urls()).toEqual(expect.arrayContaining(['http://pinned.test/', 'http://docs.kept.test/']));

  // Agent closes are restore entries with reason "agent", and the badge does not count them.
  const closed = await ext.closedList();
  expect(closed.map((e) => [e.reason, e.url])).toEqual([
    ['agent', 'http://old.test/page?token=secret#part'],
    ['agent', 'http://other.test/'],
  ]);
  expect(await ext.eval(() => chrome.action.getBadgeText({}))).toBe('');

  // The restore list for agents: newest first, filtered by words, URLs without the query.
  r = await tabsCli(ext.socket, 'closed');
  expect(r.json).toMatchObject({ total: 2, matching: 2 });
  expect(r.json.entries.map((e) => [e.url, e.closedBy])).toEqual([
    ['http://old.test/page', 'agent'],
    ['http://other.test/', 'agent'],
  ]);
  r = await tabsCli(ext.socket, 'closed', 'other');
  expect(r.json.entries.map((e) => e.restoreId)).toEqual([otherRestoreId]);
  // Several words: an entry must contain every one of them, in its title or address.
  r = await tabsCli(ext.socket, 'closed', 'page', 'old');
  expect(r.json).toMatchObject({ total: 2, matching: 1 });
  expect(r.json.entries.map((e) => e.url)).toEqual(['http://old.test/page']);
  r = await tabsCli(ext.socket, 'closed', 'other', 'page');
  expect(r.json).toMatchObject({ total: 2, matching: 0, entries: [] });

  // The popup shows agent closes as "Closed by an agent", also a single one.
  const popup = await ext.openPage('popup.html');
  await popup.locator('#tab-closed').click();
  await expect(popup.locator('#closedList .row', { hasText: 'other.test' })).toContainText('Closed by an agent');
  await expect(popup.locator('#closedList .row', { hasText: 'old.test' })).toContainText('Closed by an agent');
  await popup.goto('about:blank');

  // Restore reopens the tab in the background and takes it off the list.
  r = await tabsCli(ext.socket, 'restore', otherRestoreId, 'no-such-id');
  expect(r.json).toEqual({ restored: 1, failed: [], notInList: ['no-such-id'] });
  await expect.poll(() => ext.urls()).toContain('http://other.test/');
  expect((await ext.closedList()).map((e) => e.url)).toEqual(['http://old.test/page?token=secret#part']);
  const reopened = await ext.tabs();
  expect(reopened.find((t) => t.url === 'http://other.test/').active).toBe(false);
  expect(reopened.find((t) => t.active).url).toBe('about:blank');

  // Keep restarts the countdown, as in the popup: the tab counts as opened now.
  r = await tabsCli(ext.socket, 'keep', String(early.id), '999999');
  expect(r.json).toEqual({ kept: 1, notOpen: [999999] });
  const after = await ext.eval(() => chrome.storage.local.get('t:http://early.test/'));
  expect(Math.abs(after['t:http://early.test/'] - Date.now())).toBeLessThan(5000);

  r = await tabsCli(ext.socket, 'status');
  expect(r.json).toMatchObject({
    version: expect.any(String),
    setupDone: true,
    rule: { closeAfterDays: 7, paused: false, keptSites: ['kept.test'] },
    // Open: the blank tab, early, pinned, docs.kept, other (restored), fresh and fresh2. Due eight days
    // on: early (Keep restarts its countdown at real time) and other. Kept: active, pinned, kept site.
    tabs: { open: 7, due: 2, kept: 3 },
    waitingForOk: 0,
    restoreList: 1,
    // The tests load extension/ itself, so agents hear that it is not the release copy.
    warning: expect.stringContaining('release/extension'),
  });
  r = await tabsCli(ext.socket, 'list');
  expect(r.json.warning).toContain('Load unpacked');
});

test('agent access: the settings page shows the state, and turning it off cuts agents off', async ({ bridgeExt: ext }) => {
  test.setTimeout(60_000);
  await ext.skipSetup();
  await waitForBridge(ext.socket);
  const page = await ext.openPage('options.html');
  await expect(page.locator('#agentStatus')).toHaveText('Connected. Agents can use it now.');
  await expect(page.locator('#agentAccess')).toBeChecked();

  // Off is saved like every other setting; the host exits and agents get a clear error.
  await page.locator('#agentAccess').uncheck();
  await page.click('#primary');
  await expect(page.locator('#barStatus')).toHaveText('Saved');
  await expect(page.locator('#agentStatus')).toHaveText('Off. Agents can neither see nor close tabs.');
  await expect.poll(async () => (await tabsCli(ext.socket, 'status')).code).toBe(2);
  const r = await tabsCli(ext.socket, 'list');
  expect(r.stderr).toContain('Tab Sweeper is not reachable');

  // On again: a new host takes over the socket file the old one left behind.
  await page.locator('#agentAccess').check();
  await page.click('#primary');
  await expect(page.locator('#agentStatus')).toHaveText('Connected. Agents can use it now.');
  await waitForBridge(ext.socket);

  // Quickly off and on: the replacement host waits for the old one instead of failing.
  for (const on of [false, true, false, true]) await ext.setSettings({ agentAccess: on });
  await waitForBridge(ext.socket);
  await expect(page.locator('#agentStatus')).toHaveText('Connected. Agents can use it now.');
});

test('an untitled tab shows its address as title, and agents get that title without query, fragment and credentials', async ({ bridgeExt: ext }, testInfo) => {
  await waitForBridge(ext.socket);
  await ext.skipSetup();
  // Chromium sets the title of a page without <title> to its address: host, path, query and fragment.
  const untitled = await ext.createTab('http://notitle.test/doc?untitled=1&token=secret#frag');
  expect(untitled.title).toContain('token=secret');
  const withCredentials = await ext.createTab('http://user:pw@cred.test/x?untitled=1&key=hidden');
  const titled = await ext.createTab('http://titled.test/r?title=Report&token=other');
  // The title shows the address as Chromium displays it: decoded, and without "www.".
  const encoded = await ext.createTab('http://www.enc.test/caf%C3%A9?untitled=1&q=a%20b&x=%26amp&token=coded#f%20g');
  expect(encoded.title).toBe('enc.test/café?untitled=1&q=a b&x=%26amp&token=coded#f g');
  // A file has no host: the title is the file name with the query, decoded the same way. Over
  // 4,096 characters, Chromium cuts the title in the middle.
  const file = testInfo.outputPath('untitled.html');
  fs.writeFileSync(file, '<!doctype html><p>No title');
  const fileUrl = `file://${file}`;
  const local = await ext.createTab(`${fileUrl}?q=a%20b&x=%26amp&token=filesecret#f%20g`);
  expect(local.title).toBe('untitled.html?q=a b&x=%26amp&token=filesecret#f g');
  const long = await ext.createTab(`${fileUrl}?pad=${'x'.repeat(5000)}&token=longsecret`);
  expect(long.title.length).toBeLessThanOrEqual(4096);
  // A page that removes its token from the address keeps the old address as its title.
  const stripped = await ext.createTab('http://strip.test/callback?untitled=1&strip&code=stripsecret');
  await expect.poll(async () => (await ext.eval((id) => chrome.tabs.get(id), stripped.id)).url).toBe('http://strip.test/callback');
  expect((await ext.eval((id) => chrome.tabs.get(id), stripped.id)).title).toContain('stripsecret');
  // The same after a path with a space, on an internationalized host, and for a file name with a
  // space: the title shows the space and the Unicode host, so it does not start like the address.
  const spaced = await ext.createTab('http://space.test/call%20back?untitled&strip&code=spacesecret');
  const idn = await ext.createTab('http://xn--bcher-kva.test/a%20b?untitled&strip&code=idnsecret');
  const spacedFile = testInfo.outputPath('my report.html');
  fs.writeFileSync(spacedFile, '<!doctype html><p>No title<script>history.replaceState(null, "", location.pathname)</script>');
  const spacedFileUrl = `file://${spacedFile.replace(/ /g, '%20')}`;
  const report = await ext.createTab(`${spacedFileUrl}?token=reportsecret`);
  await expect.poll(async () => (await ext.eval((id) => chrome.tabs.get(id), report.id)).url).toBe(spacedFileUrl);
  expect((await ext.eval((id) => chrome.tabs.get(id), idn.id)).title).toBe('bücher.test/a b?untitled&strip&code=idnsecret');
  // view-source: shows another address, with its own credentials, query or data: content.
  const viewSource = await ext.createTab('view-source:http://user:pw@vs.test/x?q=1&token=vssecret#frag');
  const viewData = await ext.createTab('view-source:data:text/html,<p>vsdata</p>');
  // Right-to-left letters in a data: page: its title comes wrapped in direction marks.
  const rtlData = await ext.createTab('data:text/html,<p>%D7%A9 rtldata</p>');
  const rtlViewData = await ext.createTab('view-source:data:text/html,<p>%D7%A9 vsrtl</p>');
  expect(rtlData.title).toMatch(/^\u202a/);
  // Right-to-left letters in the address: Chromium wraps the displayed address in direction marks.
  const rtl = await ext.createTab(`http://rtl.test/%D7%A9?untitled&${'x'.repeat(5000)}&k=rtlsecret`);
  expect(rtl.title).toMatch(/^\u202a/);

  let r = await tabsCli(ext.socket, 'list');
  let tabs = byId(r.json);
  expect(tabs[untitled.id]).toMatchObject({ title: 'http://notitle.test/doc', url: 'http://notitle.test/doc' });
  expect(tabs[withCredentials.id]).toMatchObject({ title: 'http://cred.test/x', url: 'http://cred.test/x' });
  expect(tabs[titled.id]).toMatchObject({ title: 'Report', url: 'http://titled.test/r' });
  expect(tabs[encoded.id]).toMatchObject({ title: 'http://www.enc.test/caf%C3%A9', url: 'http://www.enc.test/caf%C3%A9' });
  expect(tabs[local.id]).toMatchObject({ title: fileUrl, url: fileUrl });
  expect(tabs[long.id]).toMatchObject({ title: fileUrl, url: fileUrl });
  expect(tabs[stripped.id]).toMatchObject({ title: 'strip.test/callback', url: 'http://strip.test/callback' });
  expect(tabs[rtl.id].url).toBe('http://rtl.test/%D7%A9');
  expect(tabs[viewSource.id]).toMatchObject({ title: 'view-source:http://vs.test/x', url: 'view-source:http://vs.test/x' });
  expect(tabs[viewData.id]).toMatchObject({ title: 'view-source:data:…', url: 'view-source:data:…' });
  expect(tabs[rtlData.id]).toMatchObject({ title: 'data:…', url: 'data:…' });
  expect(tabs[rtlViewData.id]).toMatchObject({ title: 'view-source:data:…', url: 'view-source:data:…' });
  expect(tabs[spaced.id]).toMatchObject({ title: 'space.test/call back', url: 'http://space.test/call%20back' });
  expect(tabs[idn.id]).toMatchObject({ title: 'bücher.test/a b', url: 'http://xn--bcher-kva.test/a%20b' });
  expect(tabs[report.id]).toMatchObject({ title: 'my report.html', url: spacedFileUrl });
  for (const hidden of ['secret', '#frag', 'hidden', 'other', 'coded', 'pw@', 'xxxx', 'vsdata', 'rtldata', 'vsrtl']) {
    expect(r.stdout).not.toContain(hidden);
  }
  // With --full-urls the agent asked for everything, the title included.
  r = await tabsCli(ext.socket, 'list', '--full-urls');
  expect(byId(r.json)[untitled.id].title).toContain('token=secret');

  // The restore entries keep the full title for the popup; close and closed answer without it.
  r = await tabsCli(ext.socket, 'close', String(untitled.id), String(withCredentials.id));
  expect(r.json.closed.map((c) => c.title).sort()).toEqual(['http://cred.test/x', 'http://notitle.test/doc']);
  r = await tabsCli(ext.socket, 'closed');
  expect(r.json.entries.map((e) => e.title).sort()).toEqual(['http://cred.test/x', 'http://notitle.test/doc']);
  for (const hidden of ['secret', '#frag', 'hidden', 'pw@']) expect(r.stdout).not.toContain(hidden);
  expect((await ext.closedList()).map((e) => e.title)).toContain(untitled.title);

  // Real titles with "?" or "#" stay as they are. Titles that start like an address are cut, and so
  // is any title at a "?" or "#" whose word holds a "=": a query, also after a space or in a file
  // name without a dot. A real title that quotes such a query loses it (research R15).
  const cut = await ext.eval(() =>
    [
      'What is a tab? Docs',
      'C# and F# guide',
      'Q&A #12',
      'docs.test/page?x=1',
      'a/b#part',
      'Yahoo!',
      'README?token=x',
      'call back#access_token=x',
      'Parse ?a=1 in JS',
    ].map(cutAddressTail)
  );
  expect(cut).toEqual(['What is a tab? Docs', 'C# and F# guide', 'Q&A #12', 'docs.test/page', 'a/b', 'Yahoo!', 'README', 'call back', 'Parse']);
});

test('the bridge answers only its own request types, not inherited names like "constructor"', async ({ bridgeExt: ext }) => {
  await waitForBridge(ext.socket);
  const ask = (request) =>
    new Promise((resolve, reject) => {
      const client = net.connect(ext.socket, () => client.write(JSON.stringify({ id: 7, ...request }) + '\n'));
      let data = '';
      client.setEncoding('utf8');
      client.on('data', (chunk) => {
        data += chunk;
        if (data.includes('\n')) {
          client.destroy();
          resolve(JSON.parse(data.slice(0, data.indexOf('\n'))));
        }
      });
      client.on('error', reject);
    });
  for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    expect(await ask({ type })).toEqual({ id: 7, ok: false, error: `Unknown request "${type}"` });
  }
  expect(await ask({ type: 'status' })).toMatchObject({ id: 7, ok: true, result: { setupDone: false } });
});

test('the CLI prints the usage after every usage error', async () => {
  // These fail before the CLI connects, so the socket does not need to exist.
  for (const args of [['close'], ['keep', 'abc'], ['restore'], ['bogus'], ['list', '--nope']]) {
    const r = await tabsCli('/nonexistent.sock', ...args);
    expect(r.code, args.join(' ')).toBe(64);
    expect(r.stderr, args.join(' ')).toContain('Usage: node agent/tabs.mjs');
  }
});

test('the CLI prints the usage for --help and -h, and names both there', async () => {
  // Help ends the CLI before it connects, so the socket does not need to exist.
  for (const flag of ['--help', '-h']) {
    const r = await tabsCli('/nonexistent.sock', flag);
    expect(r.code, flag).toBe(0);
    expect(r.stderr, flag).toBe('');
    expect(r.stdout, flag).toContain('Usage: node agent/tabs.mjs');
    expect(r.stdout, flag).toMatch(/^ {2}--help, -h {7}print this usage and exit$/m);
  }
});

test('the CLI prints an answer larger than a pipe buffer in full', async ({}, testInfo) => {
  // A stand-in for the bridge, no Chrome needed: it answers "closed" with 200 long entries, about
  // 180 KB. The CLI's output goes to a pipe (execFile), as when an agent runs it; on macOS such a
  // write is asynchronous, and the CLI once exited before it drained, after the first 64 KiB.
  const socket = path.join(os.tmpdir(), `ts-big-${testInfo.workerIndex}-${Date.now()}.sock`);
  const entries = Array.from({ length: 200 }, (_, i) => ({
    restoreId: `id-${i}`,
    title: 'T'.repeat(300),
    url: `https://example.test/${'p'.repeat(480)}/${i}`,
    closedAt: new Date(0).toISOString(),
    closedBy: 'agent',
  }));
  const server = net.createServer((client) => {
    client.setEncoding('utf8');
    client.once('data', (line) => {
      const { id } = JSON.parse(line);
      client.write(JSON.stringify({ id, ok: true, result: { total: 200, matching: 200, entries } }) + '\n');
    });
  });
  await new Promise((resolve) => server.listen(socket, resolve));
  try {
    const r = await tabsCli(socket, 'closed', '--limit', '200');
    expect(r.code).toBe(0);
    expect(r.stdout.length).toBeGreaterThan(150_000);
    expect(r.json && r.json.entries).toHaveLength(200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(socket, { force: true });
  }
});

test('without the host installed, the settings page says how to set it up, and connects once it is', async ({ ext }, testInfo) => {
  const page = await ext.openPage('options.html');
  await expect(page.locator('#agentStatus')).toContainText('Not set up on this computer');
  await expect(page.locator('#agentStatus code')).toHaveText('yarn agent:install');
  expect((await ext.eval(() => chrome.storage.session.get('bridge'))).bridge).toMatchObject({ state: 'not-installed' });

  // yarn agent:install while Chrome runs, then back to the settings page: no browser restart needed.
  const socket = installBridge(testInfo.outputPath('profile'), testInfo);
  try {
    await page.reload();
    await expect(page.locator('#agentStatus')).toHaveText('Connected. Agents can use it now.');
    expect((await tabsCli(socket, 'status')).code).toBe(0);
  } finally {
    fs.rmSync(socket, { force: true });
  }
});

test('the host serves the default socket in a private folder', async () => {
  // HOME in the temp folder: the default socket is ~/.tab-sweeper/bridge.sock, here without Chrome.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tsh-'));
  const env = { ...process.env, HOME: home };
  delete env.TAB_SWEEPER_SOCKET;
  const host = spawn(process.execPath, [path.join(ROOT, 'agent', 'host.mjs')], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const hello = await firstFrame(host);
    const socket = path.join(home, '.tab-sweeper', 'bridge.sock');
    expect(hello).toMatchObject({ type: 'hello', socket });
    expect(fs.statSync(path.dirname(socket)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(socket).mode & 0o777).toBe(0o600);
    // Chrome closing stdin ends the host; the socket file stays for the next host to check.
    const exited = new Promise((resolve) => host.on('exit', resolve));
    host.stdin.end();
    expect(await exited).toBe(0);
    expect(fs.existsSync(socket)).toBe(true);
  } finally {
    host.kill();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('the host leaves a file that is not a socket alone and says why', async () => {
  // A socket path set by hand (TAB_SWEEPER_SOCKET, yarn agent:install --socket) can name a file the
  // user keeps. Only a socket left behind by an earlier host may be removed. The temp folder keeps
  // the path short enough for a socket (about 104 bytes).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsf-'));
  const file = path.join(dir, 'notes.txt');
  fs.writeFileSync(file, 'my notes');
  const host = spawn(process.execPath, [path.join(ROOT, 'agent', 'host.mjs')], {
    env: { ...process.env, TAB_SWEEPER_SOCKET: file },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  try {
    const exited = new Promise((resolve) => host.on('exit', resolve));
    expect(await firstFrame(host)).toEqual({ type: 'hostError', error: `${file} exists and is not a socket. Choose another socket path.` });
    expect(await exited).toBe(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('my notes');
  } finally {
    host.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
