const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test: base, expect } = require('playwright/test');

const root = path.resolve(__dirname, '..');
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
      // An older profile can have hidden migration windows before the editor.
      await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(window => window.isVisible())), { timeout: 25_000 }).toBe(true);
      const page = desktop.windows().find(window => !window.isClosed()) ?? await desktop.firstWindow();
      await expect(page.getByText('File', { exact: true }).first()).toBeVisible();
      // CI displays can be too small to make the workspace docks available.
      // Keep a real window on screen while testing the wide desktop features.
      await desktop.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        const [width] = win.getContentSize();
        if (width <= 1100) win.webContents.setZoomFactor(width / 1280);
      });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeGreaterThan(1100);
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
      await use({ directory, home, launch, stop });
    } finally {
      await Promise.all([...windows].map(stop));
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  },
});

async function openLibraryScript(page, title) {
  await page.getByText('File', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Open Script…', exact: true }).click();
  await page.locator('.open-from-project-dialog').getByText(title, { exact: true }).click();
}

module.exports = { test, expect, openLibraryScript };
