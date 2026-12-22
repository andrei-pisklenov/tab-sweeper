// Releases: yarn release gives every release its own version, and the running extension
// reloads itself when a new one is on disk, without closing an open Tab Sweeper page.
import { test, expect, launch, enableDeveloperMode, installBridge, tabsCli, waitForBridge, DOCK_ENV, EXT_PATH } from './fixtures.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const RELEASE_SCRIPT = path.resolve(EXT_PATH, '..', 'scripts', 'release.mjs');
const BASE = JSON.parse(fs.readFileSync(path.join(EXT_PATH, 'manifest.json'), 'utf8')).version;

const release = (src, out) => execFileSync(process.execPath, [RELEASE_SCRIPT, src, out], { encoding: 'utf8' });
const versionIn = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;

/** Appends a line to background.js, so the test can tell which code the worker runs. */
const markCode = (src, n) => fs.appendFileSync(path.join(src, 'background.js'), `\nself.RELEASE_TEST_MARK = ${n};\n`);

test('the release script numbers releases and skips unchanged ones', async ({}, testInfo) => {
  const src = testInfo.outputPath('src');
  const out = testInfo.outputPath('release');
  fs.cpSync(EXT_PATH, src, { recursive: true });

  expect(release(src, out)).toContain(`Tab Sweeper ${BASE}.1:`);
  expect(versionIn(out)).toBe(`${BASE}.1`);
  expect(release(src, out)).toContain('nothing changed');
  expect(versionIn(out)).toBe(`${BASE}.1`);

  // Everything but the version is copied as it is.
  for (const file of ['background.js', 'popup.html', 'icons/icon16.png']) {
    expect(fs.readFileSync(path.join(out, file)).equals(fs.readFileSync(path.join(src, file)))).toBe(true);
  }
  const { version: _a, ...releasedManifest } = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  const { version: _b, ...sourceManifest } = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  expect(releasedManifest).toEqual(sourceManifest);

  // A changed file, a removed file and a changed manifest each make a new release.
  markCode(src, 1);
  release(src, out);
  expect(versionIn(out)).toBe(`${BASE}.2`);
  fs.writeFileSync(path.join(src, 'extra.txt'), 'x');
  release(src, out);
  fs.rmSync(path.join(src, 'extra.txt'));
  release(src, out);
  expect(fs.existsSync(path.join(out, 'extra.txt'))).toBe(false);
  expect(versionIn(out)).toBe(`${BASE}.4`);
  const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...manifest, description: 'Changed' }, null, 2));
  release(src, out);
  expect(versionIn(out)).toBe(`${BASE}.5`);

  // A new source version starts the release numbers again.
  const [major, minor, patch] = BASE.split('.').map(Number);
  const next = `${major}.${minor}.${patch + 1}`;
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...manifest, version: next }, null, 2));
  release(src, out);
  expect(versionIn(out)).toBe(`${next}.1`);
});

test('a copy loaded from the source folder never reloads itself, and the setup and settings say so', async ({ server }, testInfo) => {
  test.setTimeout(60_000);
  // Chrome loads extension/ itself instead of release/extension (happened during 1.3).
  const src = testInfo.outputPath('extension');
  fs.cpSync(EXT_PATH, src, { recursive: true });
  markCode(src, 1);
  const ext = await launch(testInfo.outputPath('profile'), server.port, [], { extPath: src });
  await enableDeveloperMode(ext.context);
  await expect.poll(() => ext.context.pages().some((p) => p.url().endsWith('options.html?setup=1'))).toBe(true);
  const setup = ext.context.pages().find((p) => p.url().endsWith('options.html?setup=1'));
  await expect(setup.locator('#sourceWarning')).toBeVisible();
  await expect(setup.locator('#sourceWarning')).toContainText('release/extension');
  await ext.skipSetup();

  // Work in progress: new code in the folder, and a version bump before it is finished.
  markCode(src, 2);
  const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  const [major, minor, patch] = BASE.split('.').map(Number);
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...manifest, version: `${major}.${minor}.${patch + 1}` }, null, 2));
  const reloaded = ext.context.waitForEvent('serviceworker', { timeout: 3000 }).then(() => true, () => false);
  const result = await ext.sw.evaluate(() => serialized(checkForRelease)).catch(() => 'reloading');
  expect(result).toBe('source');
  expect(await reloaded).toBe(false);
  expect(await ext.eval(() => [self.RELEASE_TEST_MARK, chrome.runtime.getManifest().version])).toEqual([1, BASE]);

  // A tab switch does not reload it either.
  await ext.eval(() => {
    lastReleaseCheck = 0;
  });
  await ext.createTab('http://switch.test/', { active: true });
  await new Promise((r) => setTimeout(r, 1000));
  expect(await ext.eval(() => self.RELEASE_TEST_MARK)).toBe(1);

  const settings = await ext.openPage('options.html');
  await expect(settings.locator('#sourceWarning')).toBeVisible();
  await expect(settings.locator('#versionText')).toHaveText(`Tab Sweeper ${BASE}`);
  await ext.context.close();
});

test('a new release reloads the extension by itself, but not while one of its pages is open', async ({ server }, testInfo) => {
  test.setTimeout(60_000);
  const src = testInfo.outputPath('src');
  const out = testInfo.outputPath('release');
  fs.cpSync(EXT_PATH, src, { recursive: true });
  markCode(src, 1);
  release(src, out);

  // With the agent bridge too: after each reload a new host has to take over the socket.
  const profile = testInfo.outputPath('profile');
  const socket = installBridge(profile, testInfo);
  const ext = await launch(profile, server.port, [], { extPath: out, env: DOCK_ENV });
  await enableDeveloperMode(ext.context);
  await ext.skipSetup();
  await ext.createTab('http://kept-data.test/');
  await ext.runCheck('alarm');
  const before = await ext.eval(async () => ({
    mark: self.RELEASE_TEST_MARK,
    version: chrome.runtime.getManifest().version,
    sessionStart: (await chrome.storage.session.get('sessionStart')).sessionStart,
    local: await chrome.storage.local.get(['setupDone', 'lastCheck', 'startupAt']),
  }));
  expect(before).toMatchObject({ mark: 1, version: `${BASE}.1`, local: { setupDone: true, lastCheck: { reason: 'alarm' } } });
  expect(await ext.eval(() => serialized(checkForRelease))).toBe('current');

  // New release while the settings page is open: the reload waits, so the page stays.
  markCode(src, 2);
  release(src, out);
  const settings = await ext.openPage('options.html');
  await expect(settings.locator('#versionText')).toHaveText(`Tab Sweeper ${BASE}.1`);
  await expect(settings.locator('#sourceWarning')).toBeHidden();
  expect(await ext.eval(() => serialized(checkForRelease))).toBe('waiting');
  expect(await ext.eval(() => self.RELEASE_TEST_MARK)).toBe(1);
  expect(settings.isClosed()).toBe(false);

  // Page closed: the next check reloads. The worker is gone before evaluate can answer.
  await settings.goto('about:blank');
  let next = ext.context.waitForEvent('serviceworker', { timeout: 10_000 });
  await ext.sw.evaluate(() => serialized(checkForRelease)).catch(() => 'reloading');
  ext.sw = await next;
  const after = await ext.eval(async () => {
    await new Promise((r) => setTimeout(r, 300)); // let the worker's start-up work finish
    return {
      mark: self.RELEASE_TEST_MARK,
      version: chrome.runtime.getManifest().version,
      sessionStart: (await chrome.storage.session.get('sessionStart')).sessionStart,
      local: await chrome.storage.local.get(['setupDone', 'lastCheck', 'startupAt', 'selfReload']),
      urls: (await chrome.tabs.query({})).map((t) => t.url),
    };
  });
  expect(after.mark).toBe(2);
  expect(after.version).toBe(`${BASE}.2`);
  // Same browser session: no startup check, data kept, the note for the reload cleared.
  expect(after.sessionStart).toBe(before.sessionStart);
  expect(after.local).toEqual(before.local);
  expect(after.urls).toContain('http://kept-data.test/');
  expect(await ext.eval(() => serialized(checkForRelease))).toBe('current');
  await waitForBridge(socket);
  const status = (await tabsCli(socket, 'status')).json;
  expect(status.version).toBe(`${BASE}.2`);
  expect(status.warning).toBeUndefined();

  // Without calling anything: switching tabs picks up the next release.
  markCode(src, 3);
  release(src, out);
  await ext.eval(() => {
    lastReleaseCheck = 0;
  });
  next = ext.context.waitForEvent('serviceworker', { timeout: 10_000 });
  await ext.sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'http://kept-data.test/' });
    await chrome.tabs.update(tab.id, { active: true });
  }).catch(() => {});
  ext.sw = await next;
  expect(await ext.eval(() => [self.RELEASE_TEST_MARK, chrome.runtime.getManifest().version])).toEqual([3, `${BASE}.3`]);
  await waitForBridge(socket);
  expect((await tabsCli(socket, 'status')).json.version).toBe(`${BASE}.3`);
  const page = await ext.openPage('options.html');
  await expect(page.locator('#versionText')).toHaveText(`Tab Sweeper ${BASE}.3`);
  await ext.context.close();
  fs.rmSync(socket, { force: true });
});

test('a page opened while a self-reload waits for the bridge stays open', async ({ server }, testInfo) => {
  test.setTimeout(60_000);
  const src = testInfo.outputPath('src');
  const out = testInfo.outputPath('release');
  fs.cpSync(EXT_PATH, src, { recursive: true });
  markCode(src, 1);
  release(src, out);
  const ext = await launch(testInfo.outputPath('profile'), server.port, [], { extPath: out });
  await enableDeveloperMode(ext.context);
  await ext.skipSetup();

  // A new release is on disk while a bridge connection attempt is still running.
  markCode(src, 2);
  release(src, out);
  await ext.eval(() => {
    bridgeTask = new Promise((resolve) => {
      self.finishBridgeAttempt = resolve;
    });
    self.releaseCheck = serialized(checkForRelease);
  });
  // The settings page opens during the wait; then the attempt ends.
  const settings = await ext.openPage('options.html');
  await expect(settings.locator('#versionText')).toHaveText(`Tab Sweeper ${BASE}.1`);
  await ext.eval(() => self.finishBridgeAttempt());
  expect(await ext.eval(() => self.releaseCheck)).toBe('waiting');
  expect(settings.isClosed()).toBe(false);
  expect(await ext.eval(() => self.RELEASE_TEST_MARK)).toBe(1);
  expect(await ext.eval(() => chrome.storage.local.get('selfReload'))).toEqual({});
  await ext.context.close();
});
