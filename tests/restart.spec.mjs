// Restart behaviour: persistent profile, browser closed and started again with --restore-last-session.
import { test, expect, launch, DAY, sleep } from './fixtures.mjs';

const byUrl = (tabs) => Object.fromEntries(tabs.map((t) => [t.url, t]));
const iso = (ms) => new Date(ms).toISOString();

// The session service writes its file a few seconds after changes; give it time before closing.
const SESSION_SAVE_WAIT_MS = 3000;

test('lastAccessed after a restart, and the extension still knows when a tab was opened', async ({ server }, testInfo) => {
  test.setTimeout(90_000);
  const profile = testInfo.outputPath('profile');

  // --- Run 1: one tab that gets activated, one that is only opened in the background.
  let ext = await launch(profile, server.port);
  await ext.skipSetup();
  await ext.setSettings({ days: 7 });
  await ext.createTab('http://never-activated.test/');
  const activated = await ext.createTab('http://activated.test/');
  await sleep(500);
  await ext.eval((id) => chrome.tabs.update(id, { active: true }), activated.id);
  await sleep(500);
  await ext.eval(async () => {
    const [blank] = await chrome.tabs.query({ url: 'about:blank' });
    await chrome.tabs.update(blank.id, { active: true });
  });
  const before = byUrl(await ext.tabs());
  await sleep(SESSION_SAVE_WAIT_MS);
  await ext.context.close();
  await sleep(2000);

  // --- Run 2: same profile, session restore.
  const restartAt = Date.now();
  ext = await launch(profile, server.port, ['--restore-last-session']);
  await expect.poll(async () => (await ext.urls()).filter((u) => u.endsWith('.test/')).length).toBe(2);
  const after = byUrl(await ext.tabs());
  const lastOpened = await ext.eval(async () => {
    const ctx = await loadContext();
    const tabs = await chrome.tabs.query({});
    return Object.fromEntries(tabs.map((t) => [t.url, lastOpenedAt(t, ctx)]));
  });

  const report = {
    chromium: ext.context.browser()?.version() ?? 'unknown',
    restartAt: iso(restartAt),
    tabs: ['http://activated.test/', 'http://never-activated.test/'].map((url) => ({
      url,
      lastAccessedBefore: iso(before[url].lastAccessed),
      lastAccessedAfter: iso(after[url].lastAccessed),
      changedBySeconds: (after[url].lastAccessed - before[url].lastAccessed) / 1000,
      extensionLastOpened: iso(lastOpened[url]),
    })),
  };
  console.log(JSON.stringify(report, null, 2));
  await testInfo.attach('restart-result.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });

  // Chrome keeps lastAccessed for a tab that was activated...
  // (Chrome stores it with a few milliseconds of rounding.)
  expect(Math.abs(after['http://activated.test/'].lastAccessed - before['http://activated.test/'].lastAccessed)).toBeLessThan(50);
  // ...but resets it to the restore time for a tab that never was.
  expect(after['http://never-activated.test/'].lastAccessed).toBeGreaterThanOrEqual(restartAt);
  // The extension's own timestamp still has the time the tab was opened.
  expect(Math.abs(lastOpened['http://never-activated.test/'] - before['http://never-activated.test/'].lastAccessed)).toBeLessThan(1000);
  expect(Math.abs(lastOpened['http://activated.test/'] - before['http://activated.test/'].lastAccessed)).toBeLessThan(1000);
  // The startup check ran (nothing was old enough to close).
  const { lastCheck } = await ext.eval(() => chrome.storage.local.get('lastCheck'));
  expect(lastCheck).toMatchObject({ reason: 'startup', closed: 0 });

  // End to end: put the 7-day limit between "opened" and "restored". Going by Chrome's reset
  // lastAccessed the tab would look new and stay open; going by when it was opened it is due.
  const opened = before['http://never-activated.test/'].lastAccessed;
  const restored = after['http://never-activated.test/'].lastAccessed;
  await ext.setOffset(7 * DAY - (Date.now() - (opened + restored) / 2));
  await ext.runCheck('alarm');
  expect(await ext.urls()).not.toContain('http://never-activated.test/');
  expect((await ext.closedList()).map((e) => e.url)).toContain('http://never-activated.test/');

  await ext.context.close();
});

test('the startup check closes old tabs that session restore brought back', async ({ server }, testInfo) => {
  test.setTimeout(60_000);
  const profile = testInfo.outputPath('profile');

  let ext = await launch(profile, server.port);
  await ext.skipSetup();
  await ext.createTab('http://restored-1.test/');
  await ext.createTab('http://restored-2.test/');
  await ext.createTab('http://restored-pinned.test/', { pinned: true });
  // Everything looks 30 days old from now on; the next scheduled check is 30 minutes away.
  await ext.setOffset(30 * DAY);
  await sleep(SESSION_SAVE_WAIT_MS);
  await ext.context.close();

  ext = await launch(profile, server.port, ['--restore-last-session']);
  await expect
    .poll(async () =>
      (await ext.closedList())
        .filter((e) => e.reason === 'startup' && e.url.endsWith('.test/'))
        .map((e) => e.url)
        .sort()
    )
    .toEqual(['http://restored-1.test/', 'http://restored-2.test/']);
  const urls = await ext.urls();
  expect(urls).toContain('http://restored-pinned.test/');
  expect(urls).not.toContain('http://restored-1.test/');
  await ext.context.close();
});

test('a URL closed or left before a quit is not taken for a restored tab when it opens again right after the start', async ({ server }, testInfo) => {
  test.setTimeout(60_000);
  const profile = testInfo.outputPath('profile');
  const old = Date.now() - 10 * DAY;

  // --- Run 1: three background tabs, all opened "10 days ago" as far as the extension knows.
  let ext = await launch(profile, server.port);
  await ext.skipSetup();
  await ext.setSettings({ days: 7 });
  await ext.createTab('http://still-open.test/');
  const closedByUser = await ext.createTab('http://closed-by-user.test/');
  const navigated = await ext.createTab('http://navigated-away.test/');
  await sleep(500);
  await ext.eval(async (t) => {
    await chrome.storage.local.set({ 't:http://still-open.test/': t, 't:http://closed-by-user.test/': t, 't:http://navigated-away.test/': t });
  }, old);
  // The user closes one tab and leaves another for a different site, then quits before any check.
  await ext.eval((id) => chrome.tabs.remove(id), closedByUser.id);
  await ext.eval((id) => chrome.tabs.update(id, { url: 'http://elsewhere.test/' }), navigated.id);
  await expect.poll(async () => (await ext.urls()).includes('http://elsewhere.test/')).toBe(true);
  await sleep(SESSION_SAVE_WAIT_MS);
  await ext.context.close();

  // --- Run 2: session restore brings back still-open.test, and the startup check closes it: it
  // was opened 10 days ago, and restore does not make it new.
  ext = await launch(profile, server.port, ['--restore-last-session']);
  await expect
    .poll(async () => (await ext.closedList()).filter((e) => e.reason === 'startup').map((e) => e.url))
    .toContain('http://still-open.test/');
  // Within the first 30 seconds, the user opens the other two URLs again in the background. They
  // are new tabs, not restored ones, so the old times must not count for them.
  const { startupAt } = await ext.eval(() => chrome.storage.local.get('startupAt'));
  await ext.createTab('http://closed-by-user.test/');
  await ext.createTab('http://navigated-away.test/');
  expect(Date.now() - startupAt).toBeLessThan(30_000);
  await ext.runCheck('alarm');
  const urls = await ext.urls();
  expect(urls).toContain('http://closed-by-user.test/');
  expect(urls).toContain('http://navigated-away.test/');
  expect(urls).toContain('http://elsewhere.test/');
  await ext.context.close();
});
