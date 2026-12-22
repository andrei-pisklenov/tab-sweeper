import { test, expect, enableDeveloperMode, DAY, sleep } from './fixtures.mjs';

test('closes a tab not opened for more than X days and keeps a recent one', async ({ ext }) => {
  await ext.setSettings({ days: 7 });
  const old = await ext.createTab('http://old.test/');
  await sleep(3000);
  const recent = await ext.createTab('http://recent.test/');
  // The clock stops 7 days after the middle of the two openings: old.test is 7 days + ~1.5 s old,
  // recent.test 7 days - ~1.5 s, however long the test takes.
  await ext.setClock((old.lastAccessed + recent.lastAccessed) / 2 + 7 * DAY);

  const result = await ext.runCheck('alarm');

  expect(result.closed).toBe(1);
  const urls = await ext.urls();
  expect(urls).not.toContain('http://old.test/');
  expect(urls).toContain('http://recent.test/');
});

test('decimal days work (0.01 days = 14.4 minutes)', async ({ ext }) => {
  await ext.setSettings({ days: 0.01 });
  await ext.createTab('http://a.test/');
  await ext.setOffset(10 * 60 * 1000);
  expect((await ext.runCheck()).closed).toBe(0);
  await ext.setOffset(15 * 60 * 1000);
  expect((await ext.runCheck()).closed).toBe(1);
});

test('never closes pinned tabs', async ({ ext }) => {
  await ext.createTab('http://pinned.test/', { pinned: true });
  await ext.createTab('http://unpinned.test/');
  await ext.setOffset(30 * DAY);

  await ext.runCheck();

  const urls = await ext.urls();
  expect(urls).toContain('http://pinned.test/');
  expect(urls).not.toContain('http://unpinned.test/');
});

test('never closes the active tab of any window', async ({ ext }) => {
  const win = await ext.eval(() => chrome.windows.create({ url: 'http://active-in-window-2.test/', focused: false }));
  await ext.createTab('http://background-in-window-2.test/', { windowId: win.id });
  await ext.setOffset(30 * DAY);

  await ext.runCheck();

  const tabs = await ext.tabs();
  const urls = tabs.map((t) => t.url);
  expect(urls).toContain('http://active-in-window-2.test/');
  expect(urls).not.toContain('http://background-in-window-2.test/');
  // The first window's active tab survives too.
  expect(tabs.filter((t) => t.active)).toHaveLength(2);
});

test('whitelisted domains are kept, including subdomains', async ({ ext }) => {
  // .test hosts: real ones like atlassian.net are HSTS-preloaded and would be upgraded to https.
  await ext.setSettings({ whitelist: ['corp.test'] });
  for (const host of ['team.corp.test', 'corp.test', 'notcorp.test', 'corp.test.evil.test', 'example.test']) {
    await ext.createTab(`http://${host}/`);
  }
  await ext.setOffset(30 * DAY);

  await ext.runCheck();

  const urls = await ext.urls();
  expect(urls).toEqual(expect.arrayContaining(['http://team.corp.test/', 'http://corp.test/']));
  for (const gone of ['http://notcorp.test/', 'http://corp.test.evil.test/', 'http://example.test/']) {
    expect(urls).not.toContain(gone);
  }
});

test('domain matching and normalization', async ({ ext }) => {
  const r = await ext.eval(() => ({
    sub: matchesDomainList('yourteam.atlassian.net', ['atlassian.net']),
    same: matchesDomainList('atlassian.net', ['atlassian.net']),
    suffixOnly: matchesDomainList('notatlassian.net', ['atlassian.net']),
    longer: matchesDomainList('atlassian.net.evil.com', ['atlassian.net']),
    normalized: parseDomainList('https://www.GitHub.com/foo\n*.atlassian.net\n.example.org:8080\nuser@host.test/x\n# comment\n\n'),
    // A comment line is dropped as a whole, commas included; commas still separate other entries.
    comments: parseDomainList('# old sites, b.test\nc.test, d.test'),
  }));
  expect(r).toEqual({
    sub: true,
    same: true,
    suffixOnly: false,
    longer: false,
    normalized: ['github.com', 'atlassian.net', 'example.org', 'host.test'],
    comments: ['c.test', 'd.test'],
  });
});

test('the audio toggle keeps tabs that play audio', async ({ ext }) => {
  const tab = await ext.createTab('http://music.test/audio');
  // Muted through the tabs API: Chrome still reports the tab as audible, but nothing reaches the speakers.
  await ext.eval((id) => chrome.tabs.update(id, { muted: true }), tab.id);
  await expect.poll(async () => (await ext.eval((id) => chrome.tabs.get(id), tab.id)).audible, { timeout: 10000 }).toBe(true);
  await ext.setOffset(30 * DAY);

  await ext.setSettings({ keepAudible: true });
  await ext.runCheck();
  expect(await ext.urls()).toContain('http://music.test/audio');

  await ext.setSettings({ keepAudible: false });
  await ext.runCheck();
  expect(await ext.urls()).not.toContain('http://music.test/audio');
});

test('the tab group toggle keeps tabs in groups', async ({ ext }) => {
  const tab = await ext.createTab('http://grouped.test/');
  await ext.eval((id) => chrome.tabs.group({ tabIds: [id] }), tab.id);
  await ext.setOffset(30 * DAY);

  await ext.setSettings({ keepGrouped: true });
  await ext.runCheck();
  expect(await ext.urls()).toContain('http://grouped.test/');

  await ext.setSettings({ keepGrouped: false });
  await ext.runCheck();
  expect(await ext.urls()).not.toContain('http://grouped.test/');
});

test('pause stops automatic checks; manual Close now still works', async ({ ext }) => {
  await ext.createTab('http://old.test/');
  await ext.setOffset(30 * DAY);
  await ext.setSettings({ paused: true });

  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, skipped: 'paused' });
  expect(await ext.runCheck('startup')).toMatchObject({ closed: 0, skipped: 'paused' });
  expect(await ext.urls()).toContain('http://old.test/');

  await ext.createTab('http://old2.test/');
  expect((await ext.runCheck('manual')).closed).toBe(2);

  await ext.setSettings({ paused: false });
  await ext.createTab('http://old3.test/');
  expect((await ext.runCheck('alarm')).closed).toBe(1);
});

test('nothing closes before the first-run setup is done', async ({ freshExt: ext }) => {
  await ext.createTab('http://old.test/');
  await ext.setOffset(30 * DAY);
  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, skipped: 'setup' });
  expect(await ext.urls()).toContain('http://old.test/');
});

test('the check alarm runs every 30 minutes', async ({ ext }) => {
  const alarm = await ext.eval(() => chrome.alarms.get('check'));
  expect(alarm.periodInMinutes).toBe(30);
  expect(alarm.scheduledTime).toBeGreaterThan(Date.now());
});

test('saves a restore entry before closing and keeps the last 200', async ({ ext }) => {
  const tab = await ext.createTab('http://docs.test/page?title=Docs%20page', { waitForFavicon: true });
  expect(tab.favIconUrl).toBe('http://docs.test/favicon.png');
  // 199 older entries already in the list.
  await ext.eval(() =>
    chrome.storage.local.set({
      closed: Array.from({ length: 199 }, (_, i) => ({
        id: `old-${i}`,
        title: `Old ${i}`,
        url: `http://old-${i}.test/`,
        favIconUrl: '',
        closedAt: Date.now() - (i + 1) * 60000,
      })),
    })
  );
  await ext.createTab('http://other.test/');
  await ext.setOffset(30 * DAY);
  const before = Date.now();

  await ext.runCheck();

  const list = await ext.closedList();
  expect(list).toHaveLength(200);
  const entry = list.find((e) => e.url === 'http://docs.test/page?title=Docs%20page');
  expect(entry).toMatchObject({ title: 'Docs page', favIconUrl: 'http://docs.test/favicon.png', reason: 'alarm' });
  expect(entry.closedAt).toBeGreaterThanOrEqual(before);
  // Newest first; the oldest entry was dropped.
  expect(list.slice(0, 2).map((e) => e.url).sort()).toEqual(['http://docs.test/page?title=Docs%20page', 'http://other.test/']);
  expect(list.map((e) => e.id)).not.toContain('old-198');
});

test('a close of more than 200 tabs keeps a restore entry for every one, until the next close', async ({ ext }) => {
  test.setTimeout(60_000);
  // 205 background tabs closed at once (setup, Close now, or a check with the guard off).
  const urls = await ext.eval(async () => {
    const tabs = await Promise.all(Array.from({ length: 205 }, (_, i) => chrome.tabs.create({ url: `about:blank#many-${i}`, active: false })));
    return (await closeTabs(tabs, 'manual')).map((e) => e.url);
  });
  expect(urls).toHaveLength(205);
  let list = await ext.closedList();
  expect(list).toHaveLength(205);
  expect(new Set(list.map((e) => e.url))).toEqual(new Set(urls));
  // The next close trims the list back to the newest 200.
  const next = await ext.createTab('http://after.test/');
  await ext.eval((tab) => closeTabs([tab], 'manual'), next);
  list = await ext.closedList();
  expect(list).toHaveLength(200);
  expect(list[0].url).toBe('http://after.test/');
});

test('a tab closed during a check does not cost the tabs before it their restore entries', async ({ ext }) => {
  const [a, gone, c] = [await ext.createTab('http://a.test/'), await ext.createTab('http://gone.test/'), await ext.createTab('http://c.test/')];
  // The user closes one tab between the check's tab query and the close: chrome.tabs.remove closes
  // a.test, then stops with "No tab with id" at gone.test.
  const closed = await ext.eval(async (tabs) => {
    await chrome.tabs.remove(tabs[1].id);
    return (await closeTabs(tabs, 'alarm')).map((e) => e.url);
  }, [a, gone, c]);
  expect(closed).toEqual(expect.arrayContaining(['http://a.test/', 'http://c.test/']));
  expect(await ext.urls()).not.toEqual(expect.arrayContaining(['http://a.test/']));
  expect(await ext.urls()).not.toEqual(expect.arrayContaining(['http://c.test/']));
  expect((await ext.closedList()).map((e) => e.url)).toEqual(expect.arrayContaining(['http://a.test/', 'http://c.test/']));
});

test('a tab activated recently is kept even if Chrome says otherwise later', async ({ ext }) => {
  // "Keep" in the popup restarts the countdown through the extension's own timestamp.
  await ext.setSettings({ days: 7 });
  const tab = await ext.createTab('http://kept.test/');
  await sleep(3000);
  // Stopped clock: the tab is 7 days + ~1.5 s old; kept now, it stays at least 1.5 s short of 7 days.
  await ext.setClock(Date.now() + 7 * DAY - 1500);
  await ext.eval((id) => keepTabs([id]), tab.id);

  expect((await ext.runCheck()).closed).toBe(0);
  expect(await ext.urls()).toContain('http://kept.test/');
});

test('the manifest key fixes the extension ID, and the popup has a keyboard shortcut', async ({ ext }) => {
  // The same ID whatever folder Chrome loads the extension from, so its data survives a move.
  expect(ext.id).toBe('cbkiiddmghjkeknlaefiealdogfhkcbh');
  const commands = await ext.eval(() => chrome.commands.getAll());
  const action = commands.find((c) => c.name === '_execute_action');
  expect(action && action.shortcut).toBeTruthy();
});

test('incognito tabs never reach Tab Sweeper, even when the user tries to allow it in incognito', async ({ ext }) => {
  // In incognito, Tab Sweeper would write the addresses to disk (timestamps, restore list) and show
  // them to agents. The manifest keeps it out, so the "Allow in Incognito" switch has no effect.
  await enableDeveloperMode(ext.context);
  const extensions = ext.context.pages().find((p) => p.url() === 'about:blank') || (await ext.context.newPage());
  await extensions.goto('chrome://extensions');
  await extensions.evaluate(
    (id) => new Promise((resolve) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, incognitoAccess: true }, () => resolve())),
    ext.id
  );
  await extensions.goto('about:blank');
  await sleep(1000); // allowing incognito reloads the extension
  expect(await ext.eval(() => chrome.extension.isAllowedIncognitoAccess())).toBe(false);

  // An extension may still open an incognito window (without access it gets no window object
  // back), but it never sees the window's tabs: nothing about them is stored, closed or listed,
  // however old they get. The second address opens as a background tab. The extension cannot
  // confirm that the window opened, so the access check above is what fails without the manifest
  // key; with access, the same steps stored and closed both tabs (.specify/bugs/incognito-tabs-stored).
  await ext.eval(() => chrome.windows.create({ incognito: true, url: ['http://private.test/page?token=secret', 'http://private-bg.test/doc'] }));
  await sleep(1000);
  await ext.setOffset(30 * DAY);
  await ext.runCheck('alarm');
  const seen = await ext.eval(async () =>
    JSON.stringify([await chrome.tabs.query({}), await chrome.storage.local.get(null), await agentHandlers.list({})])
  );
  expect(seen).not.toContain('private');
});

test('large batches wait for an OK: automatic checks hold them until Close now or Keep', async ({ ext }) => {
  await ext.setSettings({ confirmAbove: 3 });
  for (let i = 1; i <= 5; i++) await ext.createTab(`http://many-${i}.test/`);
  await ext.setOffset(30 * DAY);
  const manyOpen = async () => (await ext.urls()).filter((u) => u.includes('many-')).length;

  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, held: 5 });
  expect(await ext.runCheck('startup')).toMatchObject({ closed: 0, held: 5 });
  expect(await manyOpen()).toBe(5);
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('5');

  // Pinning three leaves two. They still wait for an OK, although two is below the limit.
  const ids = (await ext.tabs()).filter((t) => t.url.includes('many-')).map((t) => t.id);
  const held = await ext.eval(async (pin) => {
    for (const id of pin) await chrome.tabs.update(id, { pinned: true });
    return syncHeld();
  }, ids.slice(0, 3));
  expect(held).toMatchObject({ count: 2 });
  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, held: 2 });
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('2');

  // Close now closes them and ends the hold.
  expect((await ext.runCheck('manual')).closed).toBe(2);
  expect(await ext.eval(() => chrome.storage.local.get('held'))).toEqual({});
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('');

  // Up to the limit, checks close as usual.
  for (let i = 6; i <= 8; i++) await ext.createTab(`http://many-${i}.test/`);
  expect((await ext.runCheck('alarm')).closed).toBe(3);

  // With the guard off, any number closes.
  await ext.setSettings({ confirmLarge: false, confirmAbove: 3 });
  for (let i = 9; i <= 13; i++) await ext.createTab(`http://many-${i}.test/`);
  expect((await ext.runCheck('alarm')).closed).toBe(5);
  expect(await manyOpen()).toBe(3); // the pinned ones
});
