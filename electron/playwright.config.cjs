const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'specs',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'list',
  outputDir: '../test-script/output/electron',
});
