// Shared test setup: a local web server, Chromium with the unpacked extension, and helpers that
// drive chrome.* APIs inside the extension's service worker.
import { test as base, expect, chromium } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export { expect };
export const EXT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension');
export const ROOT = path.resolve(EXT_PATH, '..');
export const DAY = 24 * 60 * 60 * 1000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FAVICON = fs.readFileSync(path.join(EXT_PATH, 'icons', 'icon16.png'));
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Serves a page for any host (Chromium maps every host name to this server). */
async function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/favicon.png') {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(FAVICON);
      return;
    }
    const title = url.searchParams.get('title') || `${req.headers.host}${url.pathname}`;
    // A quiet 40 Hz tone at -60 dBFS, played only after a delay so the test can mute the tab first.
    const audio =
      url.pathname === '/audio'
        ? `<script>setTimeout(() => { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain();
             g.gain.value = 0.001; o.frequency.value = 40; o.connect(g).connect(c.destination); o.start(); }, 500);</script>`
        : '';
    // ?untitled serves a page without a <title>, so Chrome shows the address as the tab title.
    // ?strip then removes the query from the address, as OAuth callbacks do; the title keeps it.
    const titleTag = url.searchParams.has('untitled') ? '' : `<title>${escapeHtml(title)}</title>`;
    const strip = url.searchParams.has('strip') ? '<script>history.replaceState(null, "", location.pathname)</script>' : '';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      `<!doctype html><html><head><meta charset="utf-8">${titleTag}` +
        `<link rel="icon" href="/favicon.png"></head><body><h1>${escapeHtml(title)}</h1>${audio}${strip}</body></html>`
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: server.address().port,
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}

// Every browser a test launched and has not closed yet; the cleanup fixture closes them.
const launched = new Set();

/**
 * Launches Playwright's bundled Chromium with the extension. Headless needs channel "chromium"
 * (the new headless mode) for extensions to load. --mute-audio is dropped so tabs can become
 * "audible"; the audio test mutes its tab through the tabs API instead.
 */
export async function launch(userDataDir, port, extraArgs = [], { extPath = EXT_PATH, env } = {}) {
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(env ? { env } : {}),
    channel: 'chromium',
    headless: true,
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      `--host-resolver-rules=MAP * 127.0.0.1:${port}`,
      '--autoplay-policy=no-user-gesture-required',
      ...extraArgs,
    ],
  });
  launched.add(context);
  context.on('close', () => launched.delete(context));
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  return new Ext(context, sw);
}

/**
 * Turns on Developer mode, as the toggle in chrome://extensions does. Without it Chrome disables an
 * unpacked extension that reloads itself; with "Load unpacked" it is always on.
 */
export async function enableDeveloperMode(context) {
  const page = context.pages().find((p) => p.url() === 'about:blank') || (await context.newPage());
  await page.goto('chrome://extensions');
  await page.evaluate(() => new Promise((resolve) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve)));
  await page.goto('about:blank');
}

/**
 * Registers the agent bridge inside a test profile, never in the real browser: Chrome looks for
 * user-level native messaging hosts in <profile>/NativeMessagingHosts. Each test gets its own socket
 * in the temp folder (Unix socket paths are limited to about 104 bytes, too short for test-results/).
 */
export function installBridge(profileDir, testInfo) {
  const socket = path.join(os.tmpdir(), `ts-${crypto.randomBytes(4).toString('hex')}.sock`);
  execFileSync(process.execPath, [
    path.join(ROOT, 'scripts', 'agent-install.mjs'),
    '--dir', path.join(profileDir, 'NativeMessagingHosts'),
    '--launcher', testInfo.outputPath('launcher.sh'),
    '--socket', socket,
  ]);
  return socket;
}

/** Runs agent/tabs.mjs against a socket; resolves { code, stdout, stderr, json }. */
export function tabsCli(socket, ...args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(ROOT, 'agent', 'tabs.mjs'), '--socket', socket, ...args], { encoding: 'utf8' }, (error, stdout, stderr) => {
      let json = null;
      try {
        json = JSON.parse(stdout);
      } catch {
        // Not JSON (an error message, for example): json stays null.
      }
      resolve({ code: error ? error.code : 0, stdout, stderr, json });
    });
  });
}

/** Waits until the bridge answers (Chrome starts the host when the worker connects). */
export async function waitForBridge(socket) {
  await expect.poll(async () => (await tabsCli(socket, 'status')).code, { timeout: 15_000 }).toBe(0);
}

/** Chrome started from the Dock gets a minimal PATH: the bridge has to work with it. */
export const DOCK_ENV = { ...process.env, PATH: '/usr/bin:/bin' };

export class Ext {
  constructor(context, sw) {
    this.context = context;
    this.sw = sw;
    this.id = new URL(sw.url()).host;
  }

  /** Evaluates fn in the service worker (all chrome.* APIs and the worker's functions available). */
  async eval(fn, arg) {
    if (!this.context.serviceWorkers().includes(this.sw)) {
      // The worker was stopped: wake it with an extension page and pick up the new one.
      const page = await this.context.newPage();
      const next = this.context.waitForEvent('serviceworker', { timeout: 5000 }).catch(() => null);
      await page.goto(this.url('popup.html'));
      this.sw = this.context.serviceWorkers().find((w) => w.url().includes(this.id)) || (await next);
      await page.close();
    }
    return this.sw.evaluate(fn, arg);
  }

  url(file) {
    return `chrome-extension://${this.id}/${file}`;
  }

  /** Marks the first-run setup as done and closes the setup tab the install opened. */
  async skipSetup() {
    await this.eval(async () => {
      for (let i = 0; i < 50; i++) {
        const tabs = await chrome.tabs.query({});
        const setup = tabs.find((t) => (t.url || t.pendingUrl || '').includes('options.html'));
        if (setup) {
          await chrome.storage.local.set({ setupDone: true });
          await chrome.tabs.remove(setup.id);
          return;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('setup tab did not open');
    });
  }

  setSettings(partial) {
    return this.eval(async (p) => chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...p } }), partial);
  }

  /** Test-only clock shift: the extension evaluates ages as if "now" were this much later. */
  setOffset(ms) {
    return this.eval((v) => chrome.storage.local.set({ testTimeOffsetMs: v }), ms);
  }

  /** Stops the extension's clock at `ms`: ages no longer grow while the test runs. */
  setClock(ms) {
    return this.eval((v) => chrome.storage.local.set({ testNowMs: v }), ms);
  }

  /** Opens a tab through the tabs API (background by default) and waits until it has loaded. */
  createTab(url, { active = false, pinned = false, windowId, waitForFavicon = false } = {}) {
    return this.eval(
      async ({ url, active, pinned, windowId, waitForFavicon }) => {
        let tab = await chrome.tabs.create({ url, active, pinned, ...(windowId ? { windowId } : {}) });
        for (let i = 0; i < 100; i++) {
          tab = await chrome.tabs.get(tab.id);
          if (tab.status === 'complete' && tab.title && (!waitForFavicon || tab.favIconUrl)) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        return tab;
      },
      { url, active, pinned, windowId, waitForFavicon }
    );
  }

  tabs() {
    return this.eval(() => chrome.tabs.query({}));
  }

  async urls() {
    return (await this.tabs()).map((t) => t.url);
  }

  /** Runs the same check the alarm and startup run ("alarm", "startup") or the popup button ("manual"). */
  runCheck(reason = 'alarm') {
    return this.eval((r) => runCheck(r), reason);
  }

  async closedList() {
    return (await this.eval(() => chrome.storage.local.get('closed'))).closed || [];
  }

  /** Opens an extension page in the initial about:blank tab (the active one), or in a new tab. */
  async openPage(file) {
    const page = this.context.pages().find((p) => p.url() === 'about:blank') || (await this.context.newPage());
    await page.goto(this.url(file));
    return page;
  }
}

export const test = base.extend({
  /** Closes any browser a test left open (for example after a failed assertion). */
  cleanup: [
    async ({}, use) => {
      await use();
      await Promise.all([...launched].map((c) => c.close().catch(() => {})));
    },
    { auto: true },
  ],
  server: [
    async ({}, use) => {
      const server = await startServer();
      await use(server);
      await server.close();
    },
    { scope: 'worker' },
  ],
  /** Fresh profile with the extension installed; the first-run setup is still open. */
  freshExt: async ({ server }, use, testInfo) => {
    const ext = await launch(testInfo.outputPath('profile'), server.port);
    await use(ext);
    await ext.context.close();
  },
  /** Fresh profile with the agent bridge registered (ext.socket) and Chrome on a minimal PATH; setup still open. */
  bridgeExt: async ({ server }, use, testInfo) => {
    const profile = testInfo.outputPath('profile');
    const socket = installBridge(profile, testInfo);
    const ext = await launch(profile, server.port, [], { env: DOCK_ENV });
    ext.socket = socket;
    await use(ext);
    await ext.context.close();
    fs.rmSync(socket, { force: true });
  },
  /** Fresh profile with the setup already done (7 days, default exclusions). */
  ext: async ({ freshExt }, use) => {
    await freshExt.skipSetup();
    await use(freshExt);
  },
});
