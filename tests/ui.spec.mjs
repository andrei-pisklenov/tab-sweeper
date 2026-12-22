import { test, expect, DAY, sleep } from './fixtures.mjs';

test('first run: setup opens, previews what would close, and closes only the checked tabs', async ({ freshExt: ext }) => {
  // The install opened the setup page by itself.
  await expect.poll(() => ext.context.pages().some((p) => p.url().endsWith('options.html?setup=1'))).toBe(true);
  const setup = ext.context.pages().find((p) => p.url().endsWith('options.html?setup=1'));

  await ext.createTab('http://old-1.test/?title=Old%20one');
  await ext.createTab('http://old-2.test/?title=Old%20two');
  const work = await ext.createTab('http://work.example.test/?title=Work%20app');
  await sleep(3000);
  const fresh = await ext.createTab('http://new.test/?title=New%20tab');
  // The clock stops 7 days after the middle between the last old tab and the new one: the old tabs
  // are at least 7 days + ~1.5 s old, the new one 7 days - ~1.5 s, however long the test takes.
  await ext.setClock((work.lastAccessed + fresh.lastAccessed) / 2 + 7 * DAY);
  await setup.reload();

  await expect(setup.locator('h1')).toHaveText('Welcome to Tab Sweeper');
  const list = setup.locator('#previewList');
  await expect(list).toContainText('Old one');
  await expect(list).toContainText('Old two');
  await expect(list).toContainText('Work app');
  await expect(list).not.toContainText('New tab');

  // Changing the days updates the preview live.
  await setup.click('.chip[data-days="3"]');
  await expect(list).toContainText('New tab');
  await setup.click('.chip[data-days="7"]');
  await expect(list).not.toContainText('New tab');

  // "Always keep site" adds the domain to the list and the tab leaves the preview.
  await list.locator('.row', { hasText: 'Work app' }).getByRole('button', { name: 'Always keep site' }).click();
  await expect(setup.locator('#whitelist')).toHaveValue('work.example.test');
  await expect(list).not.toContainText('Work app');

  // Unchecked tabs are kept, also after a preset hides them from the preview and back.
  await list.locator('.row', { hasText: 'Old two' }).locator('input[type=checkbox]').uncheck();
  await setup.click('.chip[data-days="30"]');
  await expect(list).not.toContainText('Old two');
  await setup.click('.chip[data-days="7"]');
  await expect(list.locator('.row', { hasText: 'Old two' }).locator('input[type=checkbox]')).not.toBeChecked();
  const toClose = await list.locator('input[type=checkbox]:checked').count();
  await expect(setup.locator('#primary')).toHaveText(`Turn on and close ${toClose} tab${toClose === 1 ? '' : 's'}`);

  // Enter in a field must not turn the extension on.
  await setup.locator('#days').press('Enter');
  expect(await ext.urls()).toContain('http://old-1.test/?title=Old%20one');

  await setup.click('#primary');
  await expect(setup.locator('#done')).toBeVisible();
  await expect(setup.locator('#doneText')).toContainText(`Closed ${toClose} tab`);

  const urls = await ext.urls();
  expect(urls).not.toContain('http://old-1.test/?title=Old%20one');
  expect(urls).toEqual(
    expect.arrayContaining(['http://old-2.test/?title=Old%20two', 'http://work.example.test/?title=Work%20app', 'http://new.test/?title=New%20tab'])
  );
  const stored = await ext.eval(async () => ({ ...(await chrome.storage.sync.get('settings')), ...(await chrome.storage.local.get('setupDone')) }));
  expect(stored).toMatchObject({ setupDone: true, settings: { days: 7, whitelist: ['work.example.test'] } });

  // The unchecked tab got a fresh countdown, so the next check keeps it.
  expect((await ext.runCheck('alarm')).closed).toBe(0);

  // Undo on the done screen reopens what was closed.
  await setup.click('#undoSetup');
  await expect.poll(() => ext.urls()).toContain('http://old-1.test/?title=Old%20one');
});

test('popup: setting, next check, count, preview, Keep and Close now with Undo', async ({ ext }) => {
  await ext.setSettings({ days: 7 });
  await ext.createTab('http://old-a.test/?title=Old%20A');
  await ext.createTab('http://old-b.test/?title=Old%20B');
  await ext.createTab('http://old-c.test/?title=Old%20C');
  await sleep(3000);
  // Stopped clock: all three are 7 days + ~1.5 s old; a tab kept later stays at least 1.5 s short of 7 days.
  await ext.setClock(Date.now() + 7 * DAY - 1500);
  const popup = await ext.openPage('popup.html');

  await expect(popup.locator('#statusPill')).toHaveText('On');
  await expect(popup.locator('#ruleText')).toHaveText('Closes tabs not opened for 7 days');
  await expect(popup.locator('#nextText')).toHaveText(/^Next check \d{1,2}:\d{2}.* \(in \d+ min\) · 3 tabs will close$/);
  await expect(popup.locator('#dueCount')).toHaveText('3');
  await expect(popup.locator('#dueList .row')).toHaveCount(3);
  await expect(popup.locator('#dueList')).toContainText('old-a.test · 7 days ago');

  // Keep restarts the countdown of one tab.
  await popup.locator('#dueList .row', { hasText: 'Old C' }).getByRole('button', { name: 'Keep' }).click();
  await expect(popup.locator('#dueList .row')).toHaveCount(2);

  await expect(popup.locator('#closeNow')).toHaveText('Close 2 tabs now');
  await popup.click('#closeNow');
  await expect(popup.locator('.toast')).toContainText('Closed 2 tabs');
  let urls = await ext.urls();
  expect(urls).not.toContain('http://old-a.test/?title=Old%20A');
  expect(urls).not.toContain('http://old-b.test/?title=Old%20B');
  await expect(popup.locator('#dueList')).toContainText('Nothing to close');

  await popup.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => ext.urls()).toEqual(
    expect.arrayContaining(['http://old-a.test/?title=Old%20A', 'http://old-b.test/?title=Old%20B'])
  );
});

test('popup: restore list with Restore, search, Clear list and Undo; badge counts auto-closed tabs', async ({ ext }) => {
  await ext.createTab('http://alpha.test/?title=Alpha', { waitForFavicon: true });
  await ext.createTab('http://beta.test/?title=Beta');
  await ext.setOffset(30 * DAY);
  await ext.runCheck('alarm');
  await ext.setOffset(0);
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('2');

  const popup = await ext.openPage('popup.html');
  // It opens on "Closed" because tabs were closed automatically since it was last opened.
  await expect(popup.locator('#tab-closed')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('');
  await expect(popup.locator('#closedList .group-label')).toHaveText(['Today']);
  await expect(popup.locator('#closedList .row')).toHaveCount(2);
  const alpha = popup.locator('#closedList .row', { hasText: 'Alpha' });
  await expect(alpha.locator('img.favicon')).toHaveAttribute('src', 'http://alpha.test/favicon.png');

  await popup.fill('#search', 'bet');
  await expect(popup.locator('#closedList .row')).toHaveCount(1);
  await popup.fill('#search', '');

  await alpha.getByRole('button', { name: 'Restore' }).click();
  await expect.poll(() => ext.urls()).toContain('http://alpha.test/?title=Alpha');
  await expect(popup.locator('#closedList .row')).toHaveCount(1);
  expect((await ext.closedList()).map((e) => e.title)).toEqual(['Beta']);

  await popup.click('#clearList');
  await expect(popup.locator('#closedList')).toContainText('No closed tabs yet');
  expect(await ext.closedList()).toHaveLength(0);
  await popup.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(popup.locator('#closedList .row')).toHaveCount(1);
  expect(await ext.closedList()).toHaveLength(1);
});

test('popup: pause and resume', async ({ ext }) => {
  const popup = await ext.openPage('popup.html');
  await popup.click('#pauseBtn');
  await expect(popup.locator('#statusPill')).toHaveText('Paused');
  await expect(popup.locator('#nextText')).toContainText('paused');
  expect((await ext.eval(() => chrome.storage.sync.get('settings'))).settings.paused).toBe(true);
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('off');
  await popup.click('#pauseBtn');
  await expect(popup.locator('#statusPill')).toHaveText('On');
  expect((await ext.eval(() => chrome.storage.sync.get('settings'))).settings.paused).toBe(false);
});

test('popup: the next check stays current after a check that closed nothing', async ({ ext }) => {
  const popup = await ext.openPage('popup.html');
  await expect(popup.locator('#nextText')).toHaveText(/\(in (29|30) min\) · nothing to close$/);
  await sleep(1000); // the popup's own tab finishes loading (tab events reload the popup too)
  // A check runs while the popup stays open and closes nothing; the next one is due later then.
  await ext.eval(async () => {
    await chrome.alarms.create(CHECK_ALARM, { delayInMinutes: 45, periodInMinutes: CHECK_PERIOD_MINUTES });
    await runCheck('alarm');
  });
  await expect(popup.locator('#nextText')).toHaveText(/\(in (44|45) min\) · nothing to close$/);
});

test('popup: opens on Closed when the held tabs are no longer due', async ({ ext }) => {
  await ext.setSettings({ confirmAbove: 2 });
  const ids = [];
  for (const name of ['one', 'two', 'three']) ids.push((await ext.createTab(`http://stale-${name}.test/`)).id);
  await ext.setOffset(30 * DAY);
  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, held: 3 });
  // Tabs were closed automatically earlier, and the user closed the held tabs outside the popup
  // before the next check: the hold is still stored, but nothing waits for an OK any more.
  await ext.eval(async (tabIds) => {
    await chrome.storage.local.set({ unseenClosed: 2 });
    await chrome.tabs.remove(tabIds);
  }, ids);
  expect(await ext.eval(() => chrome.storage.local.get('held'))).toMatchObject({ held: { count: 3 } });
  const popup = await ext.openPage('popup.html');
  await expect(popup.locator('#tab-closed')).toHaveAttribute('aria-selected', 'true');
  await expect(popup.locator('#view-closed')).toBeVisible();
});

test('popup: opens on Closed when the guard was turned off after a hold', async ({ ext }) => {
  await ext.setSettings({ confirmAbove: 2 });
  for (const name of ['one', 'two', 'three']) await ext.createTab(`http://off-${name}.test/`);
  await ext.setOffset(30 * DAY);
  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, held: 3 });
  // The guard is turned off before the next check, and tabs were closed automatically earlier:
  // nothing waits for an OK any more, although the hold is still stored and the tabs are due.
  await ext.setSettings({ confirmAbove: 2, confirmLarge: false });
  await ext.eval(() => chrome.storage.local.set({ unseenClosed: 2 }));
  const popup = await ext.openPage('popup.html');
  await expect(popup.locator('#tab-closed')).toHaveAttribute('aria-selected', 'true');
  await popup.locator('#tab-due').click();
  await expect(popup.locator('#heldNotice')).toBeHidden();
  await expect(popup.locator('#dueList .row')).toHaveCount(3);
});

test('settings page: the preview shows what closes at the next check, not what is due now', async ({ ext }) => {
  await ext.createTab('http://soon.test/?title=Soon');
  await ext.setSettings({ days: 0.01 }); // 14.4 minutes
  // The tab looks 5 minutes old now, and 25 minutes old at the next check in 20 minutes.
  await ext.setOffset(5 * 60 * 1000);
  await ext.eval(() => chrome.alarms.create('check', { when: Date.now() + 20 * 60 * 1000, periodInMinutes: 30 }));
  const page = await ext.openPage('options.html');
  await expect(page.locator('#previewList')).toContainText('Soon');
  await expect(page.locator('#previewIntro')).toContainText('would close at the next check');
  // The row says how long ago the tab was opened as of now.
  await expect(page.locator('#previewList')).toContainText('last opened 5 min ago');
  expect(await ext.urls()).toContain('http://soon.test/?title=Soon');

  // A check runs while the page stays open, and the next one is a minute away: the tab is not
  // due by then, so the preview follows the new time.
  await ext.eval(async () => {
    await chrome.alarms.create('check', { when: Date.now() + 60 * 1000, periodInMinutes: 30 });
    await chrome.storage.local.set({ lastCheck: { at: Date.now(), reason: 'alarm', closed: 0 } });
  });
  await expect(page.locator('#previewList')).not.toContainText('Soon');
});

test('settings page: the preview says when the next check would hold the tabs for an OK', async ({ ext }) => {
  await ext.setSettings({ confirmAbove: 2 });
  for (const name of ['one', 'two', 'three']) await ext.createTab(`http://guard-${name}.test/`);
  await ext.setOffset(30 * DAY);
  const page = await ext.openPage('options.html');
  const intro = page.locator('#previewIntro');
  // Three due tabs, more than the limit of 2: the next check closes none and asks first.
  await expect(intro).toContainText('3 tabs would be due at the next check');
  await expect(intro).toContainText('wait for your OK in the toolbar popup');
  await expect(page.locator('#previewTitle')).toHaveText('Due at the next check');

  // With the guard off in the form, they would close.
  await page.locator('#confirmLarge').uncheck();
  await expect(intro).toContainText('3 tabs would close at the next check');
  await expect(page.locator('#previewTitle')).toHaveText('Would close at the next check');

  // A hold already waits (a check held them): even below the limit, the next check asks again.
  await page.locator('#confirmLarge').check();
  await page.locator('#confirmAbove').fill('5');
  await expect(intro).toContainText('3 tabs would close at the next check');
  await ext.eval(() => chrome.storage.local.set({ held: { count: 3, since: Date.now() } }));
  await expect(intro).toContainText('wait for your OK in the toolbar popup');
});

test('settings page: takes settings changed elsewhere and keeps its own unsaved edits', async ({ ext }) => {
  const page = await ext.openPage('options.html');
  await expect(page.locator('#barStatus')).toHaveText('All changes saved');
  // Pause in the popup (it saves the settings the same way) while the settings page stays open.
  await ext.eval(async () => saveSettings({ ...(await getSettings()), paused: true }));
  await expect(page.locator('#paused')).toBeChecked();
  await expect(page.locator('#barStatus')).toHaveText('All changes saved');

  // An unsaved edit here survives a change from elsewhere, as typed, and saving keeps both.
  await page.locator('#days').fill('3');
  await page.locator('#whitelist').fill('typed.test,');
  await ext.eval(async () => saveSettings({ ...(await getSettings()), keepAudible: false }));
  await expect(page.locator('#keepAudible')).not.toBeChecked();
  await expect(page.locator('#days')).toHaveValue('3');
  await expect(page.locator('#whitelist')).toHaveValue('typed.test,');
  await expect(page.locator('#barStatus')).toHaveText('Unsaved changes');
  await page.click('#primary');
  await expect(page.locator('#barStatus')).toHaveText('Saved');
  expect((await ext.eval(() => chrome.storage.sync.get('settings'))).settings).toMatchObject({
    days: 3,
    paused: true,
    keepAudible: false,
    whitelist: ['typed.test'],
  });
});

test('settings page: presets, decimal days, site list normalization, pause, live preview', async ({ ext }) => {
  await ext.createTab('http://stale.test/?title=Stale');
  await ext.setOffset(8 * DAY);
  const page = await ext.openPage('options.html');

  await expect(page.locator('h1')).toHaveText('Tab Sweeper settings');
  await expect(page.locator('#primary')).toBeDisabled();
  await expect(page.locator('#barStatus')).toHaveText('All changes saved');
  await expect(page.locator('#previewList')).toContainText('Stale');

  await page.click('.chip[data-days="14"]');
  await expect(page.locator('#days')).toHaveValue('14');
  await expect(page.locator('.chip[data-days="14"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#previewList')).not.toContainText('Stale');

  await page.fill('#whitelist', 'https://www.GitHub.com/foo\n*.atlassian.net\n\n');
  await page.locator('#paused').check();
  await expect(page.locator('#barStatus')).toHaveText('Unsaved changes');
  await page.click('#primary');
  await expect(page.locator('#barStatus')).toHaveText('Saved');
  await expect(page.locator('#whitelist')).toHaveValue('github.com\natlassian.net');
  const { settings } = await ext.eval(() => chrome.storage.sync.get('settings'));
  expect(settings).toEqual({
    days: 14,
    whitelist: ['github.com', 'atlassian.net'],
    keepAudible: true,
    keepGrouped: true,
    confirmLarge: true,
    confirmAbove: 10,
    paused: true,
    agentAccess: true,
  });

  await page.fill('#days', '0.01');
  await expect(page.locator('#daysHint')).toContainText('14 min 24 s');
  await page.fill('#days', '0');
  await expect(page.locator('#daysError')).toBeVisible();
  await expect(page.locator('#primary')).toBeDisabled();
  await page.fill('#days', '0.5');
  await page.click('#primary');
  await expect(page.locator('#barStatus')).toHaveText('Saved');
  expect((await ext.eval(() => chrome.storage.sync.get('settings'))).settings.days).toBe(0.5);

  // Large-batch guard: whole numbers only, and the number is kept while the guard is off.
  await page.fill('#confirmAbove', '0');
  await expect(page.locator('#confirmError')).toBeVisible();
  await expect(page.locator('#barStatus')).toHaveText('Fix the number of tabs to save.');
  await expect(page.locator('#primary')).toBeDisabled();
  await page.fill('#confirmAbove', '25');
  await page.locator('#confirmLarge').uncheck();
  await expect(page.locator('#confirmAbove')).toBeDisabled();
  await page.click('#primary');
  await expect(page.locator('#barStatus')).toHaveText('Saved');
  expect((await ext.eval(() => chrome.storage.sync.get('settings'))).settings).toMatchObject({ confirmLarge: false, confirmAbove: 25 });

  // The keyboard shortcut is shown.
  await expect(page.locator('#shortcutText kbd')).toHaveText(/S$/);
});

test('popup: tabs held by the large-batch guard wait for Close now or Keep all', async ({ ext }) => {
  await ext.setSettings({ days: 7, confirmAbove: 2 });
  for (const name of ['One', 'Two', 'Three']) await ext.createTab(`http://held-${name.toLowerCase()}.test/?title=${name}`);
  await sleep(3000);
  // Stopped clock: 7 days + ~1.5 s old, so due. After Keep all they stay at least 1.5 s short of 7 days.
  await ext.setClock(Date.now() + 7 * DAY - 1500);
  expect(await ext.runCheck('alarm')).toMatchObject({ closed: 0, held: 3 });
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('3');

  const popup = await ext.openPage('popup.html');
  await expect(popup.locator('#tab-due')).toHaveAttribute('aria-selected', 'true');
  await expect(popup.locator('#heldNotice')).toContainText('Waiting for your OK. More than 2 tabs were due at once');
  await expect(popup.locator('#nextText')).toHaveText('3 tabs wait for your OK');
  await expect(popup.locator('#dueList .row')).toHaveCount(3);
  await expect(popup.locator('#closeNow')).toHaveText('Close 3 tabs now');

  await popup.click('#keepAll');
  await expect(popup.locator('.toast')).toContainText('Kept 3 tabs for another 7 days');
  await expect(popup.locator('#heldNotice')).toBeHidden();
  await expect(popup.locator('#keepAll')).toBeHidden();
  await expect(popup.locator('#dueList')).toContainText('Nothing to close');
  expect(await ext.eval(() => chrome.storage.local.get('held'))).toEqual({});
  await expect.poll(() => ext.eval(() => chrome.action.getBadgeText({}))).toBe('');
  expect((await ext.urls()).filter((u) => u.includes('held-'))).toHaveLength(3);
});

test('popup: Restore all reopens every tab one check closed', async ({ ext }) => {
  const urls = ['Red', 'Green', 'Blue'].map((name) => `http://${name.toLowerCase()}.test/?title=${name}`);
  for (const url of urls) await ext.createTab(url);
  await ext.setOffset(30 * DAY);
  expect((await ext.runCheck('alarm')).closed).toBe(3);
  await ext.createTab('http://single.test/?title=Single');
  expect((await ext.runCheck('alarm')).closed).toBe(1);
  await ext.setOffset(0);

  const popup = await ext.openPage('popup.html');
  await expect(popup.locator('#tab-closed')).toHaveAttribute('aria-selected', 'true');
  await expect(popup.locator('#closedList .row')).toHaveCount(4);
  const batch = popup.locator('#closedList .batch');
  await expect(batch).toHaveCount(1);
  await expect(batch.locator('.batch-label')).toHaveText(/^\d{1,2}:\d{2}.* · Automatic check · 3 tabs$/);

  // Searching splits the check up into single rows.
  await popup.fill('#search', '.test');
  await expect(popup.locator('#closedList .batch')).toHaveCount(0);
  await popup.fill('#search', '');

  await batch.getByRole('button', { name: 'Restore all 3' }).click();
  await expect(popup.locator('.toast')).toContainText('Reopened 3 tabs');
  await expect.poll(() => ext.urls()).toEqual(expect.arrayContaining(urls));
  await expect(popup.locator('#closedList .row')).toHaveCount(1);
  await expect(popup.locator('#closedList')).toContainText('Single');
});

test('popup: All tabs shows the time left, or why a tab is always kept', async ({ ext }) => {
  await ext.setSettings({ days: 7, whitelist: ['keep.test'] });
  await ext.createTab('http://fresh.test/?title=Fresh');
  await ext.createTab('http://pinned.test/?title=Pinned%20page', { pinned: true });
  const grouped = await ext.createTab('http://grouped.test/?title=Grouped%20page');
  await ext.eval((id) => chrome.tabs.group({ tabIds: [id] }), grouped.id);
  await ext.createTab('http://docs.keep.test/?title=Kept%20page');

  const popup = await ext.openPage('popup.html');
  await popup.click('#tab-all');
  const all = popup.locator('#allList');
  await expect(popup.locator('#allCount')).toHaveText('5');
  await expect(all.locator('.group-label')).toHaveText(['Closes later · 1', 'Always kept · 4']);
  await expect(all.locator('.row', { hasText: 'Fresh' }).locator('.when')).toHaveText('in 7 days');
  await expect(all.locator('.row', { hasText: 'Pinned page' }).locator('.reason')).toHaveText('Pinned');
  await expect(all.locator('.row', { hasText: 'Grouped page' }).locator('.reason')).toHaveText('In a group');
  await expect(all.locator('.row', { hasText: 'Kept page' }).locator('.reason')).toHaveText('Kept site');
  // The popup itself runs in the active tab here.
  await expect(all.locator('.row', { hasText: 'Tab Sweeper' }).locator('.reason')).toHaveText('Active tab');

  await ext.setOffset(8 * DAY);
  await popup.reload();
  await popup.click('#tab-all');
  await expect(all.locator('.group-label')).toHaveText(['Due now · 1', 'Always kept · 4']);
  await expect(all.locator('.row', { hasText: 'Fresh' }).locator('.when')).toHaveText('Due');
});
