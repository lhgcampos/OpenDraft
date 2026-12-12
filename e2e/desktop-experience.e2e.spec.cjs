const { test, expect, openLibraryScript } = require('./desktop-fixture.cjs');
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

test('recovers unsynced drafts from both Electron origins without mixing projects or overwriting edits', async ({ desktop }) => {
  const seed = path.join(desktop.directory, 'seed-offline-drafts.cjs');
  const blank = path.join(desktop.directory, 'seed-offline-drafts.html');
  const document = {
    type: 'doc',
    content: [{ type: 'action', content: [{
      type: 'text', text: 'A lantern still burns.',
      marks: [
        { type: 'textStyle', attrs: { revision: 'Blue' } },
        { type: 'scriptNote', attrs: { noteId: 'fixture-note', color: '#f4d35e' } },
      ],
    }] }],
    _notes: [{ id: 'fixture-note', content: 'Keep the lantern.', anchorText: 'A lantern still burns.', color: '#f4d35e' }],
  };
  const drafts = [
    { scope: 'test-account-a', projectId: 'same-project', scriptId: 'same-draft', state: 'pending',
      script: { meta: { title: 'Pending lantern' }, content: document }, project: { name: 'Lantern' } },
    { scope: 'test-account-b', projectId: 'same-project', scriptId: 'same-draft', state: 'conflict',
      script: { meta: { title: 'Conflict lantern' }, content: document }, project: { name: 'Lantern' } },
    { scope: 'test-account-b', projectId: 'same-project', scriptId: 'old-copy', state: 'synced',
      script: { meta: { title: 'Synced lantern' }, content: document } },
  ];
  const fileDrafts = [{ ...drafts[0], state: 'problem', script: { ...drafts[0].script, meta: { title: 'Problem lantern' } } }];
  await fs.mkdir(desktop.home, { recursive: true });
  await fs.writeFile(path.join(desktop.home, 'renderer-profile-imported'), '1\n');
  await fs.writeFile(blank, '<!doctype html>');
  await fs.writeFile(seed, `
    const { app, BrowserWindow, protocol } = require('electron');
    app.setPath('userData', process.env.OPENDRAFT_TEST_PROFILE);
    protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
    async function seedRows(rows) {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('opendraft-offline-cloud', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('scripts', { keyPath: ['scope', 'projectId', 'scriptId'] });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('scripts', 'readwrite', { durability: 'strict' });
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        for (const row of rows) transaction.objectStore('scripts').put(row);
      });
      database.close();
    }
    app.whenReady().then(async () => {
      const window = new BrowserWindow({ show: false });
      protocol.handle('app', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
      await window.loadURL('app://opendraft/');
      await window.webContents.executeJavaScript('(' + seedRows + ')(' + JSON.stringify(${JSON.stringify(drafts)}) + ')');
      await window.loadFile(${JSON.stringify(blank)});
      await window.webContents.executeJavaScript('(' + seedRows + ')(' + JSON.stringify(${JSON.stringify(fileDrafts)}) + ')');
      window.destroy();
      app.quit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  await promisify(execFile)(require('electron'), [seed], {
    env: { ...process.env, OPENDRAFT_TEST_PROFILE: desktop.home }, timeout: 20_000,
  });

  const readProjects = async page => page.evaluate(async () => Promise.all(
    (await window.openDraft.libraryProjectList()).map(async project => ({
      id: project.id, drafts: await window.openDraft.libraryScriptList({ projectId: project.id }),
    })),
  ));
  const first = await desktop.launch();
  const recovered = await readProjects(first.page);
  expect(recovered.map(project => project.drafts.map(draft => draft.title)).sort()).toEqual([
    ['Conflict lantern'], ['Pending lantern'], ['Problem lantern'],
  ]);
  const project = recovered.find(project => project.drafts[0].title === 'Pending lantern');
  const key = { projectId: project.id, scriptId: project.drafts[0].id };
  expect((await first.page.evaluate(key => window.openDraft.libraryScriptRead(key), key)).content).toEqual(document);
  await first.page.getByRole('button', { name: /Blank Document/ }).click();
  await openLibraryScript(first.page, 'Pending lantern');
  await first.page.getByRole('button', { name: 'Keep one line' }).click();
  const editor = first.page.getByRole('textbox', { name: 'Screenplay editor' });
  await expect(editor.locator('[data-rev-color="Blue"]')).toContainText('A lantern still burns.');
  await expect(editor.locator('[data-note-id="fixture-note"]')).toContainText('A lantern still burns.');
  await first.page.evaluate(key => window.openDraft.libraryScriptSave({ ...key, data: { title: 'Edited lantern' } }), key);
  await desktop.stop(first.app);
  // Retry the import as if the process had exited before recording completion.
  await fs.unlink(path.join(desktop.home, 'offline-drafts-imported.json'));
  const restarted = await desktop.launch();
  expect((await readProjects(restarted.page)).flatMap(project => project.drafts.map(draft => draft.title)).sort()).toEqual([
    'Conflict lantern', 'Edited lantern', 'Problem lantern',
  ]);
  expect(await restarted.page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('opendraft-offline-cloud');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const rows = database.transaction('scripts').objectStore('scripts').getAll();
      rows.onerror = () => reject(rows.error);
      rows.onsuccess = () => { database.close(); resolve(rows.result); };
    };
  }))).toEqual(fileDrafts);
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
