const fs = require('node:fs/promises');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test, expect } = require('./desktop-fixture.cjs');

const scriptName = 'The Mill';
const attachmentName = 'location-reference.txt';
const attachment = 'The stone arch faces the river.';

async function openAssetManager(page) {
  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Asset Manager', exact: true }).click();
  const assets = page.locator('.asset-manager-content');
  await expect(assets).toBeVisible();
  return assets;
}

test('persists a project and an uploaded attachment across Electron launches', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  await page.getByRole('button', { name: /Blank Document/ }).click();
  const editor = page.locator('.screenplay-content[contenteditable="true"]');
  await editor.click();
  await page.keyboard.insertText('A lantern shines through the mill window.');
  await editor.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`);
  const projectName = page.getByPlaceholder('Project name');
  const title = page.getByPlaceholder('First Draft');
  await expect(async () => {
    await projectName.fill('Location Notes');
    await expect(projectName).toHaveValue('Location Notes', { timeout: 500 });
    await title.fill(scriptName);
    await expect(title).toHaveValue(scriptName, { timeout: 500 });
  }).toPass({ timeout: 5_000 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByPlaceholder('First Draft')).toBeHidden();
  await expect(page.getByText(scriptName, { exact: true }).first()).toBeVisible();

  const assets = await openAssetManager(page);
  await assets.getByPlaceholder('tag1, tag2, ...').fill('location');
  await assets.locator('input[type="file"]').setInputFiles({
    name: attachmentName, mimeType: 'text/plain', buffer: Buffer.from(attachment, 'utf8'),
  });
  const row = assets.getByRole('row', { name: new RegExp(attachmentName) });
  await expect(row).toContainText('#location');

  const directory = path.join(desktop.home, 'library');
  const projects = path.join(directory, 'projects');
  const projectIds = await fs.readdir(projects);
  expect(projectIds).toHaveLength(1);
  const [projectId] = projectIds;
  const projectFile = path.join(projects, projectId, 'project.json');
  const readProject = async () => JSON.parse(await fs.readFile(projectFile, 'utf8'));
  const stored = await readProject();
  expect(stored.project).toMatchObject({ id: projectId, name: 'Location Notes' });
  expect(stored.scripts.map(script => script.meta.title)).toContain(scriptName);
  expect(stored.assets).toHaveLength(1);
  const [asset] = stored.assets;
  expect(asset).toMatchObject({ original_name: attachmentName, tags: ['location'], size_bytes: Buffer.byteLength(attachment) });
  const assetPath = path.join(directory, 'assets', projectId, asset.filename);
  expect(await fs.readFile(assetPath, 'utf8')).toBe(attachment);
  await expect(fs.access(path.join(directory, 'opendraft.db'))).rejects.toMatchObject({ code: 'ENOENT' });
  // Image exporters need the managed URL's bytes for an origin-safe canvas.
  const streamed = await page.evaluate(async filename => {
    const url = `opendraft-asset://local/?path=${encodeURIComponent(filename)}`;
    const response = await fetch(url, { credentials: 'omit' });
    return [response.status, await response.text()];
  }, await fs.realpath(assetPath));
  expect(streamed).toEqual([200, attachment]);

  await desktop.stop(app);
  const restarted = await desktop.launch();
  if (!await restarted.page.getByText(scriptName, { exact: true }).first().isVisible()) {
    await restarted.page.getByText('File', { exact: true }).first().click();
    await restarted.page.getByRole('menuitem', { name: 'Open Script…', exact: true }).click();
    await restarted.page.getByText(scriptName, { exact: true }).first().dblclick();
  }
  await expect(restarted.page.locator('.screenplay-content[contenteditable="true"]'))
    .toContainText('A lantern shines through the mill window.');
  const reopened = await openAssetManager(restarted.page);
  const reopenedRow = reopened.getByRole('row', { name: new RegExp(attachmentName) });
  await expect(reopenedRow).toContainText('#location');
  await reopenedRow.getByText(attachmentName, { exact: true }).click();
  const preview = restarted.page.getByRole('dialog', { name: attachmentName });
  await expect(preview).toContainText(attachment);

  await preview.getByRole('button', { name: 'Close asset viewer' }).click();
  await reopenedRow.getByTitle('Delete', { exact: true }).click();
  await expect(reopenedRow).toBeHidden();
  expect((await readProject()).assets).toEqual([]);
  await expect(fs.access(assetPath)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('opens a script from a previous SQLite library and keeps the old file intact', async ({ desktop }) => {
  const library = path.join(desktop.home, 'library');
  const previous = path.join(library, 'opendraft.db');
  await fs.mkdir(library, { recursive: true });
  const database = new DatabaseSync(previous);
  try {
    database.exec(`
      CREATE TABLE projects(id, name, properties, created_at, updated_at);
      CREATE TABLE scripts(id, project_id, title, content, created_at, updated_at);
    `);
    const date = '2026-12-11T00:00:00.000Z';
    const screenplay = { type: 'doc', content: [
      { type: 'action', content: [{ type: 'text', text: 'A boat approaches the beacon.' }] },
    ] };
    database.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?)')
      .run('legacy-project', 'Previous Project', '{}', date, date);
    database.prepare('INSERT INTO scripts VALUES (?, ?, ?, ?, ?, ?)')
      .run('legacy-script', 'legacy-project', 'Previous Draft', JSON.stringify(screenplay), date, date);
  } finally {
    database.close();
  }
  const original = await fs.readFile(previous);

  const { page } = await desktop.launch();
  const imported = path.join(library, 'projects', 'legacy-project', 'project.json');
  const project = JSON.parse(await fs.readFile(imported, 'utf8'));
  expect(project.scripts.map(script => script.meta.title)).toEqual(['Previous Draft']);
  expect(await fs.readFile(previous)).toEqual(original);

  await page.getByRole('button', { name: /Blank Document/ }).click();
  await page.getByText('File', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Open Script…', exact: true }).click();
  await page.getByText('Previous Draft', { exact: true }).first().dblclick();
  await expect(page.locator('.screenplay-content[contenteditable="true"]')).toContainText('A boat approaches the beacon.');
});
