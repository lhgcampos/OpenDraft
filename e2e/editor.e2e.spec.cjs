const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect, openLibraryScript } = require('./desktop-fixture.cjs');

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const writingSurface = page => page.locator('.screenplay-content[contenteditable="true"]');

async function menu(page, ...labels) {
  await page.getByText(labels[0], { exact: true }).first().click();
  let scope = page;
  for (const label of labels.slice(1, -1)) {
    const parent = scope.getByRole('menuitem', { name: label, exact: true });
    await parent.press('ArrowRight');
    await expect(parent).toHaveAttribute('aria-expanded', 'true');
    scope = page.locator(`[id="${await parent.getAttribute('aria-controls')}"]`);
  }
  const label = RegExp.escape(labels.at(-1));
  const command = scope.getByText(new RegExp(`^(?:✓ )?${label}$`)).filter({ visible: true });
  await expect(command).toBeVisible();
  await command.locator('..').press('Enter');
}

async function usePicker(app, method, answer) {
  // Drive the actual renderer command and main IPC, with a deterministic
  // choice at the boundary of the operating system's modal dialog.
  await app.evaluate(({ dialog }, { method, answer }) => {
    const original = dialog[method];
    dialog[method] = async () => {
      dialog[method] = original;
      return answer;
    };
  }, { method, answer });
}

async function handleWelcome(page) {
  const blank = page.getByRole('button', { name: /Blank Document/ });
  await blank.click();
  await expect(writingSurface(page)).toBeVisible();
}

async function saveNewLibraryScript(page, project, title) {
  await writingSurface(page).press(`${modifier}+s`);
  await page.getByPlaceholder('Project name').fill(project);
  await page.getByPlaceholder('First Draft').fill(title);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByPlaceholder('First Draft')).toBeHidden();
  await expect(page).toHaveURL(/#\/project\/[^/]+\/edit\/[^/]+$/);
}

test('local library saves through the keyboard and flushes edits on native close', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await handleWelcome(page);
  const editor = writingSurface(page);
  await editor.click();
  await page.keyboard.insertText('A lighthouse blinks in the fog.');
  await saveNewLibraryScript(page, 'Pilot', 'Beacon');
  await expect(page.getByText('Beacon', { exact: true }).first()).toBeVisible();

  const finalText = 'A lighthouse blinks in the fog. A rowboat answers.';
  await editor.click();
  await editor.press(`${modifier}+a`);
  await page.keyboard.insertText(finalText);
  await expect(editor).toContainText(finalText);
  const closed = page.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
  await desktop.stop(app);

  const reopened = await desktop.launch();
  await openLibraryScript(reopened.page, 'Beacon');
  await expect(writingSurface(reopened.page)).toContainText(finalText);
});

test('opens a real window offline and isolates native IPC from web content', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await handleWelcome(page);
  expect(await app.evaluate(({ BrowserWindow, app }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const { sandbox, contextIsolation, nodeIntegration, webSecurity } = win.webContents.getLastWebPreferences();
    return { visible: win.isVisible(), version: app.getVersion(), sandbox, contextIsolation, nodeIntegration, webSecurity };
  })).toEqual({
    visible: true, version: require('../package.json').version,
    sandbox: false, contextIsolation: true, nodeIntegration: false, webSecurity: true,
  });
  expect(new URL(page.url()).protocol).toBe('file:');
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content', /(?:^|;\s*)default-src 'none'(?:;|$)/,
  );
  expect(await page.evaluate(() => ({
    platform: window.openDraft.platform,
    noNode: typeof window.require === 'undefined',
    noIpc: typeof window.ipcRenderer === 'undefined',
    named: typeof window.openDraft.getAppVersion === 'function',
    noGenericBridge: ['send', 'on', 'invoke', 'listen'].every(name => !(name in window.openDraft)),
    noDeviceSync: Object.keys(window.openDraft).every(name => !name.startsWith('librarySync')),
  }))).toEqual({
    platform: process.platform, noNode: true, noIpc: true, named: true, noGenericBridge: true, noDeviceSync: true,
  });
  const privateFile = path.join(desktop.directory, 'not-approved.txt');
  await fs.writeFile(privateFile, 'This file is outside the editor and was never approved.');
  const blocked = await page.evaluate(async ({ filename, fileUrl }) => {
    const rejected = promise => promise.then(() => false, () => true);
    return Promise.all([
      rejected(fetch('https://example.invalid/private-script')),
      rejected(window.openDraft.readDocumentText({ path: filename })),
      rejected(fetch(fileUrl)),
    ]);
  }, { filename: privateFile, fileUrl: pathToFileURL(privateFile).href });
  expect(blocked).toEqual([true, true, true]);
  await app.evaluate(({ session }) => session.defaultSession.enableNetworkEmulation({ offline: true }));
  const newPage = app.waitForEvent('window');
  await menu(page, 'File', 'New Window');
  const second = await newPage;
  await expect(second.getByText('File', { exact: true }).first()).toBeVisible();
  expect(await second.evaluate(() => window.openDraft.label)).toMatch(/^main-\d+$/);
  const manuscripts = [
    { window: page, project: 'Harbour', title: 'Beacon', text: 'A light flickers on the pier.' },
    { window: second, project: 'Hill', title: 'Lookout', text: 'The watchman closes the gate.' },
  ];
  for (const { window, project, title, text } of manuscripts) {
    const devtools = await window.context().newCDPSession(window);
    await devtools.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });
    await expect.poll(() => window.evaluate(() => navigator.onLine)).toBe(false);
    await writingSurface(window).click();
    await window.keyboard.insertText(text);
    await saveNewLibraryScript(window, project, title);
  }
  for (const { window, title, text } of manuscripts) {
    await openLibraryScript(window, title);
    await expect(writingSurface(window)).toContainText(text);
  }
  expect(await page.evaluate(async () =>
    (await indexedDB.databases()).some(database => database.name === 'opendraft-offline-cloud'),
  )).toBe(false);
});

test('suggests and undoes a local edit without a collaboration session', async ({ desktop }) => {
  const { page } = await desktop.launch();
  await handleWelcome(page);
  await menu(page, 'Tools', 'Suggest Changes');
  const editor = writingSurface(page);
  await editor.click();
  await page.keyboard.insertText('A witness steps into the room.');
  await expect(editor.locator('ins.suggestion-insert')).toContainText('A witness steps into the room.');
  await editor.press(`${modifier}+z`);
  await expect(editor.locator('ins.suggestion-insert')).toHaveCount(0);
});

test('ignores stale cloud account and routing data when opening and saving a local script', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await handleWelcome(page);
  await writingSurface(page).click();
  await page.keyboard.insertText('A kettle begins to whistle.');
  await saveNewLibraryScript(page, 'Kitchen', 'Morning');
  const [, projectId, scriptId] = new URL(page.url()).hash.match(/\/project\/([^/]+)\/edit\/([^/]+)$/);
  const server = 'https://retired-account.example.invalid';
  await page.evaluate(({ projectId, scriptId, server }) => {
    localStorage.setItem('opendraft:collabAuth', JSON.stringify({
      accessToken: 'expired-fixture-token',
      user: { id: 'old-account', displayName: 'Old Account' },
    }));
    localStorage.setItem('opendraft:cloudApiUrl', server);
    localStorage.setItem('opendraft:collabServerUrl', server.replace('https:', 'wss:'));
    localStorage.setItem('opendraft:projectSource', 'cloud');
    localStorage.setItem('opendraft:cloudProjects:old-account', JSON.stringify({ [projectId]: true }));
    localStorage.setItem('opendraft:cloudScripts:old-account', JSON.stringify({ [`${projectId}/${scriptId}`]: true }));
    localStorage.removeItem('opendraft:welcomed');
    localStorage.setItem('opendraft:last-session', JSON.stringify({
      projectId, scriptId, owner: 'old-account', at: Date.now(),
    }));
  }, { projectId, scriptId, server });
  await desktop.stop(app);

  const reopened = await desktop.launch();
  const localPage = reopened.page;
  const accountRequests = [];
  const projectErrors = [];
  localPage.on('pageerror', error => projectErrors.push(error.message));
  localPage.on('request', request => {
    if (request.url().startsWith(server)) accountRequests.push(request.url());
  });
  const devtools = await localPage.context().newCDPSession(localPage);
  await devtools.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });
  await expect.poll(() => localPage.evaluate(() => navigator.onLine)).toBe(false);
  await expect(localPage.getByRole('button', { name: /Blank Document/ })).toBeVisible();
  await handleWelcome(localPage);
  await menu(localPage, 'File', 'Open Script…');
  await localPage.locator('.open-from-project-dialog .open-file-manage-link').click();
  await expect(localPage).toHaveURL(/#\/projects$/);
  const projectCard = localPage.locator('.project-list-page .project-card');
  await expect(projectCard).toHaveCount(1);
  await projectCard.locator('.project-card-name').click();
  await expect(localPage).toHaveURL(new RegExp(`#/project/${RegExp.escape(projectId)}$`));
  await localPage.locator('.project-view').getByText('Morning', { exact: true }).click();
  const editor = writingSurface(localPage);
  await expect(editor).toContainText('A kettle begins to whistle.');

  await menu(localPage, 'Tools', 'Suggest Changes');
  await editor.press('End');
  await localPage.keyboard.insertText(' A door opens.');
  const suggestion = editor.locator('ins.suggestion-insert').filter({ hasText: 'A door opens.' });
  await expect(suggestion).toHaveAttribute('data-suggestion-by', 'You');
  await editor.press(`${modifier}+s`);
  await expect.poll(() => localPage.evaluate(
    key => window.openDraft.libraryScriptRead(key).then(script => JSON.stringify(script.content)),
    { projectId, scriptId },
  )).toContain('A door opens.');
  expect(accountRequests).toEqual([]);
  expect(projectErrors).toEqual([]);
});

test('opens, paginates and exports a feature-length screenplay through native IPC', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  const screenplay = path.join(desktop.directory, 'Feature.fountain');
  const fdx = path.join(desktop.directory, 'Feature.fdx');
  const pdf = path.join(desktop.directory, 'Feature.pdf');
  const fountain = path.join(desktop.directory, 'Roundtrip.fountain');
  const action = 'The crew crosses the harbour under a rain of sparks, searching for the boat promised at dawn.';
  const source = Array.from({ length: 145 }, (_, index) => {
    const number = index + 1;
    const productionNumber = number === 145 ? '145A' : String(number);
    return `INT. HARBOUR STATION ${number} - NIGHT #${productionNumber}#\n\n${Array(9).fill(action).join('\n\n')}\n\nMAYA\nThe tide will turn.\n`;
  }).join('\n');
  await fs.writeFile(screenplay, source);
  await usePicker(app, 'showOpenDialog', { canceled: false, filePaths: [screenplay] });
  await page.getByRole('button', { name: /Import File/ }).click();
  const editor = writingSurface(page);
  await expect(editor).toContainText('INT. HARBOUR STATION 145 - NIGHT', { timeout: 30_000 });
  await expect(page.locator('.page-sep').nth(84)).toBeAttached({ timeout: 30_000 });
  const headingCount = await editor.locator('[data-type="scene-heading"]').count();
  const editorPageCount = await page.locator('.page-sep').count();
  console.log(`Feature fixture: ${headingCount} headings and ${editorPageCount} page separators`);
  expect(headingCount).toBe(145);
  const lastHeading = editor.locator('[data-type="scene-heading"]').last();
  await expect(lastHeading).toHaveAttribute('data-scene-number', '145A');
  await menu(page, 'Tools', 'Production', 'Show Scene Numbers');
  await expect(lastHeading).toHaveAttribute('data-scene-number', '145A');
  await menu(page, 'Tools', 'Production', 'Show Scene Numbers');

  await page.getByText('File', { exact: true }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Share a Reader Copy…', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await usePicker(app, 'showSaveDialog', { canceled: false, filePath: fdx });
  await menu(page, 'File', 'Export', 'Final Draft (.fdx)');
  await expect.poll(async () => (await fs.stat(fdx).catch(() => null))?.size ?? 0).toBeGreaterThan(50_000);
  const xml = await fs.readFile(fdx, 'utf8');
  expect(xml).toContain('INT. HARBOUR STATION 145 - NIGHT');
  expect(/Number="145A"/.test(xml)).toBe(true);

  await usePicker(app, 'showSaveDialog', { canceled: false, filePath: fountain });
  await menu(page, 'File', 'Export', 'Fountain (.fountain)');
  await expect.poll(async () => (await fs.stat(fountain).catch(() => null))?.size ?? 0).toBeGreaterThan(40_000);
  expect((await fs.readFile(fountain, 'utf8')).includes('#145A#')).toBe(true);

  await usePicker(app, 'showSaveDialog', { canceled: false, filePath: pdf });
  await menu(page, 'File', 'Export', 'PDF…');
  await page.getByRole('dialog', { name: 'Export PDF' }).getByRole('button', { name: /Export/ }).click();
  await expect.poll(async () => (await fs.stat(pdf).catch(() => null))?.size ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(30_000);
  const bytes = await fs.readFile(pdf);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  const pdfPageCount = [...bytes.toString('latin1').matchAll(/\/Type \/Page\b/g)].length;
  expect(pdfPageCount).toBe(editorPageCount);
  console.log(`Exported PDF: ${pdfPageCount} pages`);

  const before = Date.now();
  await desktop.stop(app);
  const reopened = await desktop.launch(fdx);
  await expect(writingSurface(reopened.page)).toContainText('INT. HARBOUR STATION 145 - NIGHT', { timeout: 30_000 });
  expect(await writingSurface(reopened.page).locator('[data-type="scene-heading"]').count()).toBe(145);
  console.log(`FDX from an OS launch to the last scene: ${Date.now() - before} ms`);

  await desktop.stop(reopened.app);
  const fromPdf = await desktop.launch(pdf);
  await fromPdf.page.locator('.pdf-review-dialog').getByRole('button', { name: 'Import', exact: true }).click();
  await expect(writingSurface(fromPdf.page)).toContainText('INT. HARBOUR STATION 145 - NIGHT', { timeout: 30_000 });
});

test('keeps revisions, compares saved checkpoints and restores a backup in the editor', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await handleWelcome(page);
  const editor = writingSurface(page);
  await editor.click();
  await page.keyboard.insertText('The original signal is audible.');
  await editor.press(`${modifier}+s`);
  await page.getByPlaceholder('Project name').fill('Production Test');
  await page.getByPlaceholder('First Draft').fill('Signals');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByPlaceholder('First Draft')).toBeHidden();

  async function checkpoint(label) {
    await menu(page, 'File', 'Versions', 'Check In…');
    const description = page.getByPlaceholder('Describe what changed...');
    await description.fill(label);
    await page.getByRole('button', { name: 'Check In', exact: true }).click();
    await expect(description).toBeHidden();
  }
  await checkpoint('First signal');
  const folder = path.join(desktop.directory, 'snapshots');
  await fs.mkdir(folder);
  await usePicker(app, 'showOpenDialog', { canceled: false, filePaths: [folder] });
  await menu(page, 'File', 'Backups', 'Back Up Now');
  await page.getByRole('button', { name: 'Choose Folder…', exact: true }).click();
  await expect.poll(async () => (await fs.readdir(folder, { recursive: true }))
    .find(name => name.endsWith('.json') || name.endsWith('.odraft'))).toBeTruthy();

  await menu(page, 'Tools', 'Production', 'Revision Mode');
  await editor.click();
  await editor.press('End');
  await page.keyboard.insertText(' Red lights flash.');
  await expect(editor.locator('[data-rev]')).toContainText('Red lights flash.');
  await checkpoint('Lights added');

  await menu(page, 'File', 'Versions', 'Version History');
  const versions = page.locator('.version-history-list .version-item');
  await expect(versions.filter({ hasText: 'First signal' })).toBeVisible();
  await expect(versions.filter({ hasText: 'Lights added' })).toBeVisible();
  await versions.filter({ hasText: 'First signal' }).getByRole('checkbox').check();
  await versions.filter({ hasText: 'Lights added' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Compare Selected' }).click();
  await expect(page.getByText('Red lights flash.', { exact: false }).last()).toBeVisible();
  await page.locator('.script-diff-close').click();
  await page.locator('.version-history-close').click();

  await menu(page, 'File', 'Backups', 'Recover Backup…');
  await page.locator('.recover-backup-item').first().click();
  await expect(page.locator('.recover-backup-preview-text')).toContainText('The original signal');
  await page.getByRole('button', { name: 'Open as New Script' }).click();
  await expect(page.locator('.recover-backup-dialog')).toBeHidden();
  await expect(writingSurface(page)).toContainText('The original signal is audible.');
  await expect(writingSurface(page)).not.toContainText('Red lights flash.');
});

test('recovers an unsaved draft after a renderer crash', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await handleWelcome(page);
  await writingSurface(page).click();
  const draft = 'An unsaved signal survives the renderer crash.';
  await page.keyboard.insertText(draft);
  await expect.poll(() => page.evaluate(text =>
    Object.entries(localStorage).some(([key, value]) => key.startsWith('opendraft:recovery') && value.includes(text)),
  draft)).toBe(true);

  const crashed = page.waitForEvent('crash');
  await app.evaluate(({ BrowserWindow }) => {
    setImmediate(() => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
  });
  await crashed;
  await desktop.stop(app);

  const reopened = await desktop.launch();
  await expect(reopened.page.getByText('Recover unsaved changes?', { exact: true })).toBeVisible();
  await reopened.page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(writingSurface(reopened.page)).toContainText(draft);
});

test('opens a full teleplay and uses the navigator, character profiles and Beat Board', async ({ desktop }) => {
  const episode = path.join(desktop.directory, 'Soundstage.odraft');
  const line = (type, text) => ({ type, content: [{ type: 'text', text }] });
  const sceneHeading = number => `INT. SOUNDSTAGE ${number} - NIGHT`;
  const response = 'The crew waits beside the camera. Only the red tally light breaks the dark.';
  const content = Array.from({ length: 72 }, (_, index) => {
    const sequence = index % 12 === 0 ? [line('newAct', `ACT ${index / 12 + 1}`)] : [];
    return [
      ...sequence,
      line('sceneHeading', sceneHeading(index + 1)),
      ...Array.from({ length: 10 }, () => line('action', response)),
      line('character', 'MAYA'),
      line('dialogue', 'Ready when you are.'),
    ];
  }).flat();
  await fs.writeFile(episode, JSON.stringify({
    odraft_version: 2, format: 'opendraft-script', meta: { title: 'Soundstage' },
    content: { type: 'doc', content, _templateId: '__one_hour_drama__' },
  }));
  const began = Date.now();
  const { app, page } = await desktop.launch(episode);
  const editor = writingSurface(page);
  await expect(editor.locator('[data-type="new-act"]')).toHaveCount(6);
  await expect(editor.locator('[data-type="scene-heading"]')).toHaveCount(72);
  await expect(page.locator('.page-sep').nth(35)).toBeAttached();
  console.log(`Teleplay: ${await page.locator('.page-sep').count()} pages in ${Date.now() - began} ms`);

  const nav = page.locator('.scene-navigator');
  if (!await nav.isVisible()) await menu(page, 'View', 'Panels', 'Navigator');
  await nav.getByText(sceneHeading(37), { exact: true }).click();
  await expect(editor.locator('[data-type="scene-heading"]').nth(36)).toBeInViewport();

  const panelMessages = [];
  page.on('console', message => { if (message.text().includes('[panels]') || message.type() === 'error') panelMessages.push(message.text()); });
  page.on('pageerror', error => panelMessages.push(error.message));
  const popped = app.waitForEvent('window');
  await nav.locator('[data-panel-popout="open"]').click();
  const panel = await popped;
  try {
    await expect(panel.locator('.scene-navigator').getByText(sceneHeading(37), { exact: true })).toBeVisible();
  } catch (error) {
    console.log('Panel diagnostics:', panel.url(), await panel.locator('body').innerText().catch(() => ''), panelMessages);
    throw error;
  }
  expect(await panel.evaluate(() => typeof window.openDraft)).toBe('undefined');
  await panel.close();
  await expect(nav).toBeVisible();

  await menu(page, 'View', 'Panels', 'Character Profiles');
  await page.locator('.sp-row-name').getByText('MAYA', { exact: true }).click();
  const age = page.locator('input[id^="char-age-"]');
  await age.fill('33');
  await expect(age).toHaveValue('33');
  await menu(page, 'View', 'Panels', 'Beat Board');
  await expect(page.locator('.beat-board .beat-board-title')).toHaveText('Beat Board');
});

test('leaves the menu and page usable when starting in a narrow desktop window', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.setZoomFactor(1);
    win.setSize(960, 650);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(1100);
  await page.reload();
  await handleWelcome(page);
  const editor = writingSurface(page);
  await editor.click();
  await page.keyboard.insertText('A narrow window still has room to write.');
  await expect(editor).toContainText('A narrow window still has room to write.');
  await page.getByText('File', { exact: true }).first().click();
  await expect(page.getByRole('menuitem', { name: /New Script/ })).toBeVisible();
});

for (const [navigator, spellcheck] of [[false, false], [false, true], [true, false], [true, true]]) {
  test(`edits and undoes a 150-page screenplay (Navigator ${navigator ? 'on' : 'off'}, spellcheck ${spellcheck ? 'on' : 'off'})`, async ({ desktop }) => {
    const { screenplay } = await import('../src/scripts/renderer/test/fixtures/longScreenplay.mjs');
    const content = screenplay(184);
    content.content.splice(-14);
    Object.assign(content, {
      _sceneHeadingSpaceBefore: null,
      _templateId: 'screenplay',
    });
    const filename = path.join(desktop.directory, 'Typing fixture.odraft');
    await fs.writeFile(filename, JSON.stringify({
      odraft_version: 2, format: 'opendraft-script', meta: { title: 'Typing fixture' }, content,
    }));

    const { page } = await desktop.launch(filename);
    const editor = writingSurface(page);
    const headings = content.content.filter(node => node.type === 'sceneHeading').length;
    await expect(editor.locator('[data-type="scene-heading"]')).toHaveCount(headings);
    await expect(page.locator('.page-sep').nth(140)).toBeAttached();
    const nav = page.locator('.scene-navigator');
    if (await nav.isVisible() !== navigator) await menu(page, 'View', 'Panels', 'Navigator');
    if (navigator) await expect(nav.locator('.scene-count')).toHaveText(String(headings));
    else await expect(nav).toBeHidden();

    if (spellcheck) {
      await menu(page, 'Edit', 'Spelling & Grammar', 'Auto Spell Check');
      await expect(editor.locator('.spell-error').first()).toBeAttached();
    } else {
      await expect(editor.locator('.spell-error')).toHaveCount(0);
    }

    const dialogue = editor.locator('[data-type="dialogue"]').nth(80);
    const originalText = await dialogue.innerText();
    await dialogue.click();
    const selection = () => page.evaluate(() => {
      const { anchorNode, anchorOffset, focusOffset } = window.getSelection();
      return { text: anchorNode?.textContent, anchorOffset, focusOffset };
    });
    const before = await selection();
    const scroll = page.locator('.editor-main');
    const scrollTop = () => scroll.evaluate(el => el.scrollTop);
    const top = await scrollTop();
    await dialogue.hover();
    await page.mouse.wheel(0, 1000);
    await expect.poll(scrollTop).toBeGreaterThan(top + 500);
    expect(await selection()).toEqual(before);
    await editor.press('End');
    await page.keyboard.insertText(' A new reply.');
    await expect(editor).toContainText('A new reply.');
    await editor.press(`${modifier}+z`);
    await expect(editor).not.toContainText('A new reply.');
    await expect(dialogue).toHaveText(originalText);
    await editor.press(`${modifier}+Shift+z`);
    await expect(editor).toContainText('A new reply.');
  });
}
