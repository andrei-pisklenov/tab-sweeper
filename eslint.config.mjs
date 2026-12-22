import fs from 'node:fs';
import js from '@eslint/js';
import globals from 'globals';

// The extension has no modules and no build step: its scripts share one global scope. core.js and
// ui-common.js are loaded by the pages through <script> tags, and the service worker loads core.js
// and its own scripts (background.js and worker/*.js) through importScripts. So the top-level
// functions and constants of one script are globals in the others. Their names are read from the
// files, so no list goes stale.
const topLevelNames = (file) =>
  Object.fromEntries(
    [...fs.readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/^(?:async\s+)?(function\*?|const|let)\s+([A-Za-z_$][\w$]*)/gm)].map(
      ([, kind, name]) => [name, kind === 'let' ? 'writable' : 'readonly']
    )
  );
const namesOf = (files) => Object.assign({}, ...files.map((file) => topLevelNames(`./${file}`)));
const core = topLevelNames('./extension/core.js');
const ui = topLevelNames('./extension/ui-common.js');
const workerFiles = [
  'extension/background.js',
  ...fs.readdirSync(new URL('./extension/worker/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `extension/worker/${f}`),
];
const worker = namesOf(workerFiles);

export default [
  { ignores: ['node_modules/', '.yarn/', '.pnp.*', 'release/', 'test-results/', 'playwright-report/', '.claude/'] },
  js.configs.recommended,
  {
    files: ['extension/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions },
    },
    // Top-level declarations are shared with the other scripts, so only local ones must be used.
    rules: { 'no-unused-vars': ['error', { vars: 'local' }] },
  },
  // Each worker script sees core.js and the other worker scripts, not its own names (those would
  // count as redeclared globals).
  ...workerFiles.map((file) => ({
    files: [file],
    languageOptions: { globals: { ...globals.serviceworker, ...core, ...namesOf(workerFiles.filter((f) => f !== file)) } },
  })),
  {
    files: ['extension/options.js', 'extension/popup.js'],
    languageOptions: { globals: { ...core, ...ui } },
  },
  {
    files: ['extension/ui-common.js'],
    languageOptions: { globals: core },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: globals.node },
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  {
    // Functions passed to page.evaluate run in a page, and those passed to ext.eval in the service
    // worker, where the extension's own functions are globals. The screenshot script works the same way.
    files: ['tests/**/*.mjs', 'scripts/screenshots.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, ...globals.webextensions, ...core, ...worker },
    },
    // Playwright fixtures that use no other fixture take an empty pattern: async ({}, use) => ...
    rules: { 'no-empty-pattern': 'off' },
  },
];
