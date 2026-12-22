// Takes the README screenshots (docs/media/*.png): the real popup and settings page in Playwright's
// bundled Chromium, headless, with a throwaway profile and made-up sites. It never touches the
// user's Chrome or release/. Usage: yarn screenshots
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DAY, EXT_PATH, ROOT, launch } from '../tests/fixtures.mjs';

const OUT = path.join(ROOT, 'docs', 'media');
const HOUR = DAY / 24;
const MINUTE = HOUR / 60;

// The pages show 10:12 tomorrow as the current time, so the pictures don't depend on when they are
// taken, and the next check lies in the future for Chrome's real clock too.
const NOW = new Date(Date.now() + DAY).setHours(10, 12, 0, 0);

// Made-up sites: [host, title, icon letter, icon color, days since last opened, options].
const TABS = [
  ['recipes.example', 'Slow-roasted tomato pasta', 'R', '#d9480f', 12],
  ['trains.example', 'Berlin to Copenhagen: timetable', 'T', '#1971c2', 10.5],
  ['shop.example', 'Desk lamp, brushed steel', 'S', '#9c36b5', 9],
  ['news.example', 'Why cities are planting tiny forests', 'N', '#2b8a3e', 8],
  ['forum.example', 'Best way to descale a kettle?', 'F', '#e67700', 7.4],
  ['docs.example', 'Release checklist', 'D', '#3b5bdb', 0, { active: true }],
  ['videos.example', 'Sourdough for beginners', 'V', '#c92a2a', 4.2],
  ['plants.example', 'Which houseplants like shade', 'P', '#2f9e44', 5.8],
  ['wiki.example', 'Tardigrade', 'W', '#495057', 2.5],
  ['mail.example', 'Inbox', 'M', '#1098ad', 0.1, { pinned: true }],
  ['calendar.example', 'Calendar: this week', 'C', '#5c940d', 0.2, { pinned: true }],
  ['board.team.example', 'Sprint board', 'B', '#364fc7', 8.5],
];
const KEPT_SITES = ['team.example', 'bank.example'];

// Made-up restore list: [reason, age of the close, tabs as [host, title, letter, color]].
const CLOSED = [
  ['agent', 25 * MINUTE, [['docs.example', 'Release checklist (old copy)', 'D', '#3b5bdb']]],
  ['alarm', 2 * HOUR, [
    ['museum.example', 'Opening hours and tickets', 'M', '#862e9c'],
    ['weather.example', 'Weekend forecast', 'W', '#1c7ed6'],
    ['garden.example', 'When to prune an apple tree', 'G', '#2f9e44'],
  ]],
  ['alarm', DAY + HOUR, [
    ['hotels.example', 'Rooms near the old harbor', 'H', '#e8590c'],
    ['maps.example', 'Walking route: harbor to castle', 'M', '#099268'],
  ]],
];

const iconSvg = (letter, color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/>` +
  `<text x="16" y="23" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="20" font-weight="700" fill="#fff">${letter}</text></svg>`;

const sites = new Map(TABS.map(([host, title, letter, color]) => [host, { title, icon: iconSvg(letter, color) }]));
const server = http.createServer((req, res) => {
  const site = sites.get(req.headers.host);
  if (req.url === '/icon.svg' && site) {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    res.end(site.icon);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><title>${site?.title ?? 'Example'}</title><link rel="icon" href="/icon.svg">`);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-sweeper-shots-'));
let ext;
try {
  // A four-part version, as a release copy has: the source folder would show its warning card.
  const copy = path.join(temp, 'extension');
  fs.cpSync(EXT_PATH, copy, { recursive: true });
  const manifestFile = path.join(copy, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: `${manifest.version}.1` }));

  ext = await launch(path.join(temp, 'profile'), server.address().port, [], { extPath: copy });
  await ext.skipSetup();
  await ext.setSettings({ days: 7, whitelist: KEPT_SITES });
  const times = {};
  // Chrome's own "last opened" is now for every tab, so the clock stands 20 days ahead and each
  // tab gets a stored time between now and then.
  const clock = NOW + 20 * DAY;
  for (const [host, , , , days, options] of TABS) {
    const tab = await ext.createTab(`http://${host}/`, { ...options, waitForFavicon: true });
    times[`t:${tab.url}`] = clock - days * DAY;
  }
  const closed = CLOSED.flatMap(([reason, age, tabs], batch) =>
    tabs.map(([host, title, letter, color], i) => ({
      id: `demo-${batch}-${i}`,
      batch: `demo-${batch}`,
      reason,
      title,
      url: `http://${host}/`,
      favIconUrl: `data:image/svg+xml,${encodeURIComponent(iconSvg(letter, color))}`,
      closedAt: NOW - age,
    }))
  );
  await ext.setClock(clock);
  await ext.eval((data) => chrome.storage.local.set(data), { ...times, closed });
  await ext.eval((at) => chrome.alarms.create('check', { when: at, periodInMinutes: 30 }), NOW + 18 * MINUTE);

  fs.mkdirSync(OUT, { recursive: true });
  const page = await ext.openPage('popup.html');
  await page.clock.setFixedTime(NOW);
  // The popup and the settings page run in a tab here. Leave that tab out of the lists and count the
  // site opened last as the active tab, as when the toolbar popup is open over it.
  await page.addInitScript(() => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (filter) =>
      (await query(filter))
        .filter((tab) => !tab.url.startsWith(location.origin))
        .map((tab) => ({ ...tab, active: tab.url === 'http://docs.example/' }));
  });
  const cdp = await ext.context.newCDPSession(page);
  /** Saves the page (or its first `width` pixels) at twice its size, in light and dark. */
  const shoot = async (name, width, height) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.waitForTimeout(300);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 2 } });
      fs.writeFileSync(path.join(OUT, `${name}-${colorScheme}.png`), Buffer.from(data, 'base64'));
    }
  };

  await page.goto(ext.url('popup.html'));
  await page.locator('#dueList .row').first().waitFor();
  for (const view of ['due', 'closed', 'all']) {
    await page.click(`#tab-${view}`);
    // All tabs starts with the due ones, which the first picture shows: scroll on to the others.
    if (view === 'all') {
      await page.evaluate(() => {
        const label = [...document.querySelectorAll('#allList .group-label')].find((e) => e.textContent.startsWith('Closes later'));
        label.scrollIntoView({ block: 'start' });
      });
    }
    await shoot(`popup-${view}`, 380, 530);
  }

  await page.setViewportSize({ width: 760, height: 1100 });
  await page.goto(ext.url('options.html'));
  await page.locator('#previewList .row').first().waitFor();
  await shoot('settings', 760, 1100);
  console.log(`Screenshots written to ${path.relative(ROOT, OUT)}/`);
} finally {
  await ext?.context.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(temp, { recursive: true, force: true });
}
