// Copies extension/ to release/extension/, the folder Chrome loads for daily use. Changes in
// extension/ reach the browser only through this step (yarn release runs the tests first).
//
// Every release that changes something gets its own version: the source version plus a release
// number, for example 1.2.0.3. manifest.json is written last. The running extension compares the
// version on disk with the one it loaded and reloads itself when they differ (see
// extension/worker/release.js), so a new release reaches Chrome without a click. The manifest's
// "key" keeps the extension ID the same, whichever folder Chrome loads it from.
//
// Usage: node scripts/release.mjs [source] [target]   (defaults: extension, release/extension)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(process.argv[2] || path.join(root, 'extension'));
const target = path.resolve(process.argv[3] || path.join(root, 'release', 'extension'));
const MANIFEST = 'manifest.json';
const MAX_RELEASE = 65535; // Chrome allows at most 65535 in each part of a version.

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('.')) return [];
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full)];
  });
}

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

const sourceManifest = readJson(path.join(source, MANIFEST));
const baseVersion = sourceManifest.version;
if (!/^\d+\.\d+\.\d+$/.test(baseVersion)) {
  throw new Error(`${MANIFEST} needs a three-part version such as 1.2.0 (the release adds the fourth), not "${baseVersion}"`);
}

const wanted = listFiles(source).filter((file) => file !== MANIFEST);
const wantedSet = new Set([...wanted, MANIFEST]);

// Files are replaced one by one instead of deleting the folder, so Chrome never finds it missing.
let changed = 0;
for (const file of wanted) {
  const from = path.join(source, file);
  const to = path.join(target, file);
  const data = fs.readFileSync(from);
  if (fs.existsSync(to) && fs.readFileSync(to).equals(data)) continue;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, data);
  changed++;
}
let removed = 0;
for (const file of listFiles(target)) {
  if (!wantedSet.has(file)) {
    fs.rmSync(path.join(target, file));
    removed++;
  }
}

// The manifest goes last: a new version on disk means every other file is in place.
const previous = readJson(path.join(target, MANIFEST));
const previousRelease =
  previous && previous.version.startsWith(`${baseVersion}.`) ? Number(previous.version.split('.')[3]) || 0 : 0;
const asReleased = (release) => JSON.stringify({ ...sourceManifest, version: `${baseVersion}.${release}` }, null, 2) + '\n';
const unchanged =
  !changed && !removed && previousRelease > 0 && fs.readFileSync(path.join(target, MANIFEST), 'utf8') === asReleased(previousRelease);
const release = unchanged ? previousRelease : (previousRelease % MAX_RELEASE) + 1;
if (!unchanged) {
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, MANIFEST), asReleased(release));
}

const rel = path.relative(process.cwd(), target) || '.';
const version = `${baseVersion}.${release}`;
if (unchanged) {
  console.log(`Tab Sweeper ${version}: nothing changed in ${rel}.`);
} else {
  console.log(`Tab Sweeper ${version}: ${changed + 1} file(s) updated, ${removed} removed in ${rel}.`);
  console.log(
    'Chrome picks it up the next time Tab Sweeper wakes up, usually within a minute of switching tabs. ' +
      'While its popup or settings page is open, it waits until they are closed.'
  );
}
