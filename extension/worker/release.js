/*
 * Picking up a new release: the copy in release/extension reloads itself when yarn release has put
 * a new version on disk. Part of specs/002-release-self-update.
 */
'use strict';

// A tab switch looks for a new release at most this often, see checkForRelease.
const RELEASE_CHECK_INTERVAL_MS = 60 * 1000;
// A self-reload takes well under a second; an older note comes from a reload that never finished.
const SELF_RELOAD_MAX_MS = 30 * 1000;
let lastReleaseCheck = 0;

// Chrome serves the extension's files from disk, but keeps running the service worker it loaded at
// the last (re)load. yarn release writes manifest.json last, with a new version, so a version on
// disk that differs from the loaded one means a complete new release is waiting. Checked when the
// worker starts, after every alarm, and on tab switches at most once per RELEASE_CHECK_INTERVAL_MS.

/**
 * Reloads the extension when a new release is on disk. Returns "current", "waiting" (a Tab Sweeper
 * page is open: a reload would close it, so the next check tries again), "reloading", or "source"
 * (loaded from the source folder, which never reloads itself).
 */
async function checkForRelease() {
  lastReleaseCheck = Date.now();
  const loaded = chrome.runtime.getManifest().version;
  // In the source folder the version changes while the code is still being written. A copy loaded
  // from there would reload into unfinished code and keep running it until the next version change
  // (it happened during 1.3). The setup and settings pages tell the user to load the release.
  if (!isReleaseCopy(loaded)) return 'source';
  let onDisk;
  try {
    const response = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    onDisk = (await response.json()).version;
  } catch {
    return 'current'; // For example while the release is writing the file; the next check sees it.
  }
  if (!onDisk || onDisk === loaded) return 'current';
  const open = await chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] });
  if (open.length) return 'waiting';
  await ready;
  // A reload while Chrome is still starting the bridge host could leave the host running (see
  // connectBridge), so let a connection attempt finish first.
  if (bridgeTask) await bridgeTask;
  const { sessionStart } = await chrome.storage.session.get('sessionStart');
  await chrome.storage.local.set({ selfReload: { at: Date.now(), sessionStart, from: loaded, to: onDisk } });
  // A page may have opened while this waited: look again right before the reload.
  if ((await chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] })).length) {
    await chrome.storage.local.remove('selfReload');
    return 'waiting';
  }
  console.info(`Tab Sweeper: reloading for release ${onDisk} (running ${loaded})`);
  chrome.runtime.reload();
  return 'reloading';
}
