import { defineConfig } from '@playwright/test';

// Each test launches its own headless Chromium with a fresh profile and the unpacked extension
// (see tests/fixtures.mjs), so no browser projects are configured here.
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.mjs',
  timeout: 45_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  outputDir: './test-results',
});
