const { defineConfig } = require('playwright/test');

module.exports = defineConfig({
  testDir: '..',
  testMatch: '**/*.e2e.spec.cjs',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'list',
  outputDir: process.env.OPENDRAFT_E2E_OUTPUT ?? '../../test-results/desktop',
});
