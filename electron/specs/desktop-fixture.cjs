const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test: base, expect } = require('@playwright/test');

const root = path.resolve(__dirname, '../..');
const test = base.extend({
  desktop: async ({}, use) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-e2e-'));
    const home = path.join(directory, 'profile');
    const windows = new Set();
    const executablePath = process.env.OPENDRAFT_TEST_APP ? path.resolve(root, process.env.OPENDRAFT_TEST_APP) : undefined;
    async function launch(...filenames) {
      const desktop = await _electron.launch({
        executablePath,
        cwd: root,
        args: [...(executablePath ? [] : [root]), '--lang=en-US', ...filenames],
        env: { ...process.env, OPENDRAFT_TEST_PROFILE: home, OPENDRAFT_BACKGROUND: '1' },
      });
      windows.add(desktop);
      const page = await desktop.firstWindow();
      await expect(page.getByText('File', { exact: true }).first()).toBeVisible();
      return { app: desktop, page };
    }
    async function stop(app) {
      if (app.process().exitCode !== null) return;
      const exited = new Promise(resolve => app.process().once('exit', resolve));
      await app.evaluate(({ app }) => { setImmediate(() => app.exit(0)); }).catch(() => {});
      await exited;
      windows.delete(app);
    }
    try {
      await use({ directory, launch, stop });
    } finally {
      await Promise.all([...windows].map(stop));
      await fs.rm(directory, { recursive: true, force: true });
    }
  },
});

module.exports = { test, expect };
