const { test, expect } = require('./desktop-fixture.cjs');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

test('imports earlier Electron draft preferences once and omits authentication data', async ({ desktop }) => {
  const seed = path.join(desktop.directory, 'seed-electron-profile.cjs');
  await fs.writeFile(seed, `
    const { app, BrowserWindow, protocol, session } = require('electron');
    app.setPath('userData', process.env.OPENDRAFT_TEST_PROFILE);
    protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
    app.whenReady().then(async () => {
      protocol.handle('app', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
      const window = new BrowserWindow({ show: false });
      await window.loadURL('app://opendraft/');
      await window.webContents.executeJavaScript(
        "localStorage.setItem('opendraft:theme', 'light'); localStorage.setItem('opendraft:authToken', 'fixture-token')",
      );
      session.defaultSession.flushStorageData();
      window.destroy();
      app.quit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  await promisify(execFile)(require('electron'), [seed], {
    env: { ...process.env, OPENDRAFT_TEST_PROFILE: desktop.home }, timeout: 20_000,
  });
  const { app, page } = await desktop.launch();
  expect(await page.evaluate(() => [localStorage.getItem('opendraft:theme'), localStorage.getItem('opendraft:authToken')]))
    .toEqual(['light', null]);
  expect(await fs.readFile(path.join(desktop.home, 'renderer-profile-imported'), 'utf8')).toBe('1\n');
  await page.evaluate(() => localStorage.setItem('opendraft:theme', 'dark'));
  await desktop.stop(app);
  const restarted = await desktop.launch();
  expect(await restarted.page.evaluate(() => localStorage.getItem('opendraft:theme'))).toBe('dark');
});

test('opens the bundled manual and changes language locally', async ({ desktop }) => {
  const { page } = await desktop.launch();
  await page.getByRole('button', { name: /Blank Document/ }).click();

  const externalRequests = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url())) externalRequests.push(request.url());
  });

  await page.getByText('Help', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'User Manual…' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to OpenDraft' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'System Settings' }).click();
  await expect(page.getByRole('heading', { name: 'System Settings' })).toBeVisible();
  await expect(page.locator('nav.settings-nav').getByRole('button', { name: /^Account\b/ })).toHaveCount(0);
  await page.getByRole('radio', { name: /Português \(Brasil\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Configurações do sistema' })).toBeVisible();
  expect(externalRequests).toEqual([]);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  await expect(page.getByRole('heading', { name: 'Configurações do sistema' })).toBeVisible();
});
