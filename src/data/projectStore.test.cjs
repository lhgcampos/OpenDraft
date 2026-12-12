const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { registerLibraryIpc } = require('./register_library_ipc');
const { createLibraryBridge, libraryInvokeChannels } = require('../preload/library_bridge');

const doc = (text, block = 'sceneHeading') => ({
  type: 'doc', content: [{ type: block, content: [{ type: 'text', text }] }],
});

async function temporaryProfile(t) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-library-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const workspace = await fs.realpath(temporary);
  const paths = { userData: path.join(workspace, 'profile'), appData: workspace, home: workspace };
  return { ...paths, app: { getPath: name => paths[name] } };
}

async function connect(app, importLegacy = false, { degraded = false } = {}) {
  const handlers = new Map();
  const register = (channel, handler) => {
    assert(!handlers.has(channel), channel);
    handlers.set(channel, handler);
  };
  await registerLibraryIpc(register, { app, importLegacy });
  assert.deepEqual(new Set(degraded ? ['library:ping'] : libraryInvokeChannels), new Set(handlers.keys()));
  return createLibraryBridge({ safeInvoke: async (channel, args) => {
    const handler = handlers.get(channel);
    assert(handler, channel);
    return structuredClone(await handler(null, structuredClone(args)));
  } });
}

test('saves independent projects, checkpoints, links, templates and locations to disk', async t => {
  const { app, userData } = await temporaryProfile(t);
  const library = await connect(app);
  await library.libraryPing();
  const project = await library.libraryProjectCreate({ name: 'Cabin', properties: { language: 'pt' } });
  const other = await library.libraryProjectCreate({ name: 'Forest' });
  const key = { projectId: project.id };
  const working = await library.libraryScriptCreate({ ...key, data: { title: 'Pilot', content: doc('INT. CABIN – NIGHT') } });
  const treatment = await library.libraryScriptCreate({ ...key, data: { title: 'Outline', format: 'treatment', content: doc('Someone walks in.', 'paragraph') } });
  const script = { ...key, scriptId: working.meta.id };
  const first = await library.libraryVersionCreate({ ...key, message: 'First draft' });
  const second = await library.libraryVersionCreate({ ...key, message: 'Same text' });
  const projectDirectory = path.join(userData, 'library', 'projects', project.id);
  const historyFiles = path.join(projectDirectory, 'version-content');
  assert.equal((await fs.readdir(historyFiles)).length, 2, 'identical documents share their stored checkpoint bodies');

  await assert.rejects(library.libraryVersionScripts({ projectId: other.id, hash: first.hash }), /Version not found/);
  await assert.rejects(library.libraryScriptSave({ ...script, data: { content: doc(' ') } }), /empty document/);
  assert.deepEqual((await library.libraryScriptRead(script)).content, working.content);
  await Promise.all([
    library.libraryProjectUpdate({ ...key, changes: { color: '#abcdef' } }),
    library.libraryProjectUpdate({ ...key, changes: { pinned: true } }),
    library.libraryScriptSave({ ...script, data: { title: 'Pilot, Revised' } }),
  ]);
  const link = { ...script, path: path.join(userData, 'Cabin.fountain'), format: 'fountain',
    syncedHash: 'known-hash', syncedMtime: 1, pending: true, lastError: 'offline' };
  await library.libraryLinkRecord({ link });
  await library.libraryFolderIgnoreUpdate({ ...key, name: 'Pilot.FOUNTAIN' });
  const asset = { id: 'portrait', filename: 'portrait.png', original_name: 'portrait.png', mime_type: 'image/png',
    size_bytes: 8, tags: [], created_at: new Date().toISOString() };
  const picture = Uint8Array.from([1, 3, 5, 7, 9, 1, 3, 5]);
  await library.libraryAssetRecord({ ...key, asset, bytes: picture });
  await library.libraryAssetTags({ ...key, assetId: asset.id, tags: ['cast'] });
  assert.equal(await library.libraryLocationWrite({ ...key, original: null, locations: [{ id: 'l1', name: 'Cabin' }] }), true);
  assert.equal(await library.libraryLocationWrite({ ...key, original: null, locations: [] }), false);
  await library.libraryTemplateRecord({ template: { id: 'my-format', name: 'Custom Style' } });
  await library.libraryVersionDelete({ ...key, hash: first.hash });
  assert.deepEqual((await fs.readdir(historyFiles)).length, 2);

  const reopened = await connect(app);
  assert.deepEqual(await reopened.libraryProjectRead(key), {
    ...await library.libraryProjectRead(key), color: '#abcdef', pinned: true,
  });
  assert.deepEqual(await reopened.libraryVersionList({ ...key, scriptId: working.meta.id }), [second]);
  assert.deepEqual(await reopened.libraryLinkList({ scriptId: working.meta.id, pending: true }), [link]);
  assert.deepEqual(await reopened.libraryLinkList({ scriptId: treatment.meta.id }), []);
  assert.deepEqual(await reopened.libraryFolderIgnores(key), ['pilot.fountain']);
  assert.deepEqual(await reopened.libraryAssetCatalog(), [{ id: asset.id, filename: asset.filename }]);
  assert.deepEqual((await reopened.libraryAssetList(key))[0].tags, ['cast']);
  assert.deepEqual(await reopened.libraryAssetRead({ ...key, assetId: asset.id }), picture);
  assert.deepEqual(await reopened.libraryLocationRead(key), [{ id: 'l1', name: 'Cabin' }]);
  assert.deepEqual(await reopened.libraryTemplateList(), [{ id: 'my-format', name: 'Custom Style' }]);

  await reopened.libraryVersionRestore({ ...key, hash: second.hash });
  const restored = await reopened.libraryScriptRead(script);
  assert.equal(restored.meta.title, 'Pilot');
  assert.deepEqual(restored.content, working.content);
  assert.equal((await reopened.libraryScriptRead({ ...key, scriptId: treatment.meta.id })).meta.format, 'treatment');
  await reopened.libraryAssetRemove({ ...key, assetId: asset.id });
  await assert.rejects(reopened.libraryAssetRead({ ...key, assetId: asset.id }), /Asset not found/);
  await assert.rejects(fs.access(path.join(userData, 'library', 'assets', project.id, asset.filename)), { code: 'ENOENT' });
  await reopened.libraryVersionDelete({ ...key, hash: second.hash });
  assert.deepEqual(await fs.readdir(historyFiles), []);
  assert.deepEqual(await reopened.libraryProjectDelete(key), [working.meta.id]);
  assert.equal(await reopened.libraryLocationWrite({ ...key, original: null, locations: [] }), false);
  await assert.rejects(fs.access(projectDirectory), { code: 'ENOENT' });
  assert.deepEqual((await reopened.libraryProjectList()).map(entry => entry.id), [other.id]);
});

test('keeps sync merges conditional on the project binding and the latest saved body', async t => {
  const { app } = await temporaryProfile(t);
  const library = await connect(app);
  const { id } = await library.libraryProjectCreate({ name: 'Studio' });
  const key = { projectId: id };
  await library.librarySyncEnable({ ...key, scope: 'account', bindingId: 'binding', generation: 'first' });
  const binding = await library.librarySyncBinding(key);
  const created = await library.libraryScriptCreate({ ...key, data: { title: 'Pilot', content: doc('Old draft') } });
  const script = { ...key, scriptId: created.meta.id };
  const original = await library.librarySyncReadDeviceContent(script);
  await library.libraryScriptSave({ ...script, data: { content: doc('Saved locally') } });
  assert.equal(await library.librarySyncPullDeviceContent({ binding, meta: created.meta, body: doc('Old cloud'), original }), false);

  const latest = await library.librarySyncReadDeviceContent(script);
  await library.librarySyncDisable({ ...key, generation: 'disabled' });
  assert.equal(await library.librarySyncPullDeviceContent({ binding, meta: created.meta, body: doc('Old cloud'), original: latest }), false);
  const base = { script_id: created.meta.id, content_hash: 'good', cloud_revision: 'last', device_updated: '', cloud_updated: '' };
  await library.librarySyncRememberScriptBase({ binding, base, content: created.content });
  assert.deepEqual(await library.librarySyncScriptBaseContent(script), created.content);
  assert.deepEqual((await library.librarySyncReadDeviceContent(script)).content, doc('Saved locally'));
  assert.equal(await library.librarySyncRestart({ ...key, scope: 'different', bindingId: 'new', generation: 'new' }), true);
  await library.librarySyncRememberScriptBase({ binding, base, content: created.content });
  assert.deepEqual(await library.librarySyncScriptBases(key), []);
});

test('imports a historical library including WAL data once, with its versions and media intact', async t => {
  const { app, userData } = await temporaryProfile(t);
  const libraryDirectory = path.join(userData, 'library');
  await fs.mkdir(path.join(libraryDirectory, 'assets', 'old-project'), { recursive: true });
  await fs.writeFile(path.join(libraryDirectory, 'assets', 'old-project', 'photo.png'), 'historical media');
  const filename = path.join(libraryDirectory, 'opendraft.db');
  const db = new DatabaseSync(filename);
  t.after(() => db.close());
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE projects(id, name, properties, created_at, updated_at);
    CREATE TABLE scripts(id, project_id, title, content, created_at, updated_at);
    CREATE TABLE version_commits(id, project_id, message, created_at);
    CREATE TABLE version_scripts(id, commit_id, script_id, title, content, content_hash, inherited);
    CREATE TABLE versions(id, project_id, message, created_at, snapshot);
    CREATE TABLE assets(id, project_id, filename, original_name, mime_type, size_bytes, tags, created_at);
    CREATE TABLE formatting_templates(id, name, description, mode, rules, force_break_before, line_spacing, created_at, updated_at);
    CREATE TABLE project_locations(project_id, data);
    CREATE TABLE script_files(script_id, project_id, path, format, synced_hash, synced_mtime, pending, last_error);
    CREATE TABLE project_folder_ignores(project_id, name);
  `);
  const date = '2026-12-11T00:00:00Z';
  const scriptContent = doc('Original treatment.', 'paragraph');
  db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?)').run('old-project', 'Legacy', '{"language":"pt"}', date, date);
  db.prepare('INSERT INTO scripts VALUES (?, ?, ?, ?, ?, ?)').run('old-script', 'old-project', 'Treatment', JSON.stringify(scriptContent), date, date);
  db.prepare('INSERT INTO version_commits VALUES (?, ?, ?, ?)').run('base', 'old-project', 'Base version', date);
  db.prepare('INSERT INTO version_commits VALUES (?, ?, ?, ?)').run('later', 'old-project', 'Later', '2026-12-12T00:00:00Z');
  db.prepare('INSERT INTO version_scripts VALUES (?, ?, ?, ?, ?, ?, ?)').run('one', 'base', 'old-script', 'Treatment', JSON.stringify(scriptContent), 'same', 0);
  db.prepare('INSERT INTO version_scripts VALUES (?, ?, ?, ?, ?, ?, ?)').run('two', 'later', 'old-script', 'New title', null, 'same', 1);
  db.prepare('INSERT INTO versions VALUES (?, ?, ?, ?, ?)').run('full', 'old-project', 'Old format', '2026-12-10T00:00:00Z', JSON.stringify([{ id: 'old-script', title: 'Full snapshot', content: doc('Earliest body') }]));
  db.prepare('INSERT INTO assets VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('photo', 'old-project', 'photo.png', 'photo.png', 'image/png', 16, '["reference"]', date);
  db.prepare('INSERT INTO formatting_templates VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('old-template', 'Imported style', '', 'standard', '{}', '["sceneHeading"]', 1.25, date, date);
  db.prepare('INSERT INTO project_locations VALUES (?, ?)').run('old-project', '[{"id":"old-loc","name":"Legacy location"}]');
  db.prepare('INSERT INTO script_files VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('old-script', 'old-project', path.join(userData, 'Treatment.fountain'), 'fountain', 'stored', 9, 1, 'offline');
  db.prepare('INSERT INTO project_folder_ignores VALUES (?, ?)').run('old-project', 'old.fountain');
  const originalDb = await fs.readFile(filename);
  const originalWal = await fs.readFile(filename + '-wal');

  const library = await connect(app, true);
  const key = { projectId: 'old-project' };
  const script = { ...key, scriptId: 'old-script' };
  assert.equal((await library.libraryProjectRead(key)).name, 'Legacy');
  assert.equal((await library.libraryScriptRead(script)).meta.format, 'treatment');
  assert.deepEqual((await library.libraryScriptRead(script)).content, scriptContent);
  const [history] = await library.libraryVersionScripts({ ...key, hash: 'later' });
  assert.equal(history.title, 'New title');
  assert.deepEqual(JSON.parse(history.content), scriptContent);
  assert.equal((await library.libraryVersionList(key)).length, 3);
  assert.equal((await library.libraryTemplateList())[0].lineSpacing, 1.25);
  assert.equal((await library.libraryLocationRead(key))[0].name, 'Legacy location');
  assert.equal((await library.libraryAssetList(key))[0].id, 'photo');
  assert.equal(await fs.readFile(path.join(libraryDirectory, 'assets', 'old-project', 'photo.png'), 'utf8'), 'historical media');
  assert.equal((await library.libraryLinkList(script))[0].syncedHash, 'stored');
  assert.deepEqual(await library.libraryFolderIgnores(key), ['old.fountain']);
  assert.deepEqual(await fs.readFile(filename), originalDb);
  assert.deepEqual(await fs.readFile(filename + '-wal'), originalWal);

  await library.libraryProjectUpdate({ ...key, changes: { name: 'Modernized' } });
  db.prepare('UPDATE projects SET name = ?').run('Old profile changed');
  const reopened = await connect(app, true);
  assert.equal((await reopened.libraryProjectRead(key)).name, 'Modernized');
});

test('leaves a failed legacy import untouched and lets the next launch retry', async t => {
  const { app, userData } = await temporaryProfile(t);
  const directory = path.join(userData, 'library');
  await fs.mkdir(path.join(directory, 'file-fallback'), { recursive: true });
  const filename = path.join(directory, 'opendraft.db');
  await fs.writeFile(filename, 'invalid database');
  const fallbackFile = path.join(directory, 'file-fallback', 'recoverable.json');
  await fs.writeFile(fallbackFile, 'historical recovery data');

  const degraded = await connect(app, true, { degraded: true });
  await assert.rejects(degraded.libraryPing(), /Could not open the OpenDraft project library/);
  await assert.rejects(fs.access(path.join(directory, 'projects')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(filename, 'utf8'), 'invalid database');
  assert.equal(await fs.readFile(fallbackFile, 'utf8'), 'historical recovery data');

  // Simulate restoring the old library from a backup before restarting.
  await fs.rename(filename, filename + '.unreadable');
  const repaired = new DatabaseSync(filename);
  repaired.exec(`
    CREATE TABLE projects(id, name, properties, created_at, updated_at);
    INSERT INTO projects VALUES ('recoverable', 'Recovered', '{}', '2026-12-11T00:00:00Z', '2026-12-11T00:00:00Z');
  `);
  repaired.close();
  const recovered = await connect(app, true);
  assert.equal((await recovered.libraryProjectList())[0].name, 'Recovered');
});
