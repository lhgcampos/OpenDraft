const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { registerStorage } = require('./storage.cjs');

const databaseId = 'sqlite:opendraft.db';
const baseOptions = { baseDir: 'AppData', recursive: true };

function fakeWindow() {
  const window = new EventEmitter();
  window.webContents = new EventEmitter();
  window.isDestroyed = () => false;
  return window;
}

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-storage-')));
  const paths = {
    userData: path.join(root, 'profile'),
    appData: path.join(root, 'previous'),
    documents: path.join(root, 'Documents'),
    home: root,
  };
  await fs.mkdir(paths.documents);
  const cleanup = [];
  t.after(async () => {
    for (const close of cleanup.reverse()) close();
    await fs.rm(root, { recursive: true, force: true });
  });
  let selection;
  const desktop = {
    app: { getPath: name => paths[name] },
    dialog: {
      showOpenDialog: () => ({ canceled: !selection, filePaths: selection ? [selection] : [] }),
      showSaveDialog: () => ({ canceled: !selection, filePath: selection }),
    },
  };
  return {
    paths,
    root,
    onClose(close) { cleanup.push(close); },
    choose(file) { selection = file; },
    async start(importLegacy = false) {
      const handlers = new Map();
      const storage = await registerStorage((channel, handler) => handlers.set(channel, handler), { importLegacy }, desktop);
      cleanup.push(storage.close);
      const window = fakeWindow();
      return { ...storage, window, call: (name, args = {}, owner = window) => handlers.get(name)(owner, args) };
    },
  };
}

test('file access requires native selection, survives restart, and prevents a symlink escape', async t => {
  const f = await fixture(t);
  const app = await f.start();
  const folder = path.join(f.root, 'Project');
  const original = path.join(folder, 'opening.fdx');
  const external = path.join(f.root, 'unselected.fdx');
  await fs.mkdir(folder);
  await fs.writeFile(original, 'Opening scene.');
  await fs.writeFile(external, 'Outside the approved folder');
  await assert.rejects(app.call('read_text_file', { path: original }), /Choose this file/);

  f.choose(folder);
  assert.equal(await app.call('dialog:open', { options: { directory: true } }), folder);
  assert.equal(await app.call('read_text_file', { path: original }), 'Opening scene.');
  if (process.platform !== 'win32') {
    const alias = path.join(folder, 'escape.fdx');
    await fs.symlink(external, alias);
    await assert.rejects(app.call('read_text_file', { path: alias }), /Choose this file/);
    assert.deepEqual((await app.call('list_dir_entries', { path: folder })).map(entry => entry.name), ['opening.fdx']);

    const internal = path.join(folder, 'link.fdx');
    const renamedLink = path.join(folder, 'renamed-link.fdx');
    await fs.symlink('opening.fdx', internal);
    await app.call('rename_path', { from: internal, to: renamedLink });
    assert.equal(await fs.readlink(renamedLink), 'opening.fdx');
    await app.call('delete_file', { path: renamedLink });
    assert.equal(await fs.readFile(original, 'utf8'), 'Opening scene.');
  }
  await assert.rejects(app.call('delete_file', { path: folder }), /ordinary file/);

  const restarted = await f.start();
  assert.equal(await restarted.call('read_text_file', { path: original }), 'Opening scene.');
  await assert.rejects(restarted.call('read_text_file', { path: external }), /Choose this file/);

  const occupied = path.join(folder, 'occupied.fdx');
  await fs.writeFile(occupied, 'Protected screenplay');
  await assert.rejects(restarted.call('rename_path', { from: original, to: occupied }), /already exists/);
  assert.equal(await fs.readFile(occupied, 'utf8'), 'Protected screenplay');
  const renamed = path.join(folder, 'renamed.fdx');
  await restarted.call('rename_path', { from: original, to: renamed });
  assert.equal(await fs.readFile(renamed, 'utf8'), 'Opening scene.');
  await assert.rejects(fs.stat(original), { code: 'ENOENT' });
});

test('an atomic overwrite keeps a separately recoverable source and preserves same-named originals', async t => {
  const f = await fixture(t);
  const app = await f.start();
  const a = path.join(f.root, 'a', 'draft.fountain');
  const b = path.join(f.root, 'b', 'draft.fountain');
  for (const [file, original] of [[a, 'Version A'], [b, 'Version B']]) {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, original);
    await app.authorizeOpenPath(file);
    await app.call('save_text_atomic', { path: file, contents: 'New screenplay' });
    assert.equal(await fs.readFile(file, 'utf8'), 'New screenplay');
  }

  const entries = await app.call('list_source_backups');
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].name, entries[1].name);
  assert.deepEqual(new Set(entries.map(item => item.sourcePath)), new Set([a, b]));
  const restored = await app.call('read_source_backup', { name: entries.find(item => item.sourcePath === a).name });
  assert.equal(Buffer.from(restored).toString(), 'Version A');
  await assert.rejects(app.call('read_source_backup', { name: '../opendraft.db' }), /Invalid backup/);

  const backupFolder = path.join(f.paths.documents, 'OpenDraft Backups', 'Feature');
  await app.call('ensure_dir', { path: backupFolder });
  const snapshot = path.join(backupFolder, 'snapshot.odraft');
  await app.call('save_text_atomic', { path: snapshot, contents: '{"content":"draft"}' });
  assert.equal(await app.call('read_text_file', { path: snapshot }), '{"content":"draft"}');
  assert.ok((await app.call('probe_directory', { path: backupFolder })).writable);
  assert.deepEqual(await fs.readdir(backupFolder), ['snapshot.odraft']);
});

test('library attachments support binary IPC and ranged asset streaming', async t => {
  const f = await fixture(t);
  const app = await f.start();
  const library = await app.call('path:appDataDir');
  await app.call('fs:mkdir', { path: 'scratch-assets', options: baseOptions });
  const relative = 'scratch-assets/clip.mp3';
  const bytes = new Uint8Array([0, 1, 2, 3, 4, 5]);
  await app.call('fs:writeFile', { path: relative, contents: bytes, options: baseOptions });
  assert.deepEqual(await app.call('fs:readFile', { path: relative, options: baseOptions }), bytes);
  await assert.rejects(app.call('fs:readFile', { path: 'opendraft.db', options: baseOptions }), /outside the library/);

  const asset = 'app://opendraft/local-asset?path=' + encodeURIComponent(path.join(library, relative));
  const response = await app.serveAsset(new Request(asset, { headers: { range: 'bytes=2-4' } }));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Range'), 'bytes 2-4/6');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([2, 3, 4]));
  assert.equal((await app.serveAsset(new Request(asset, { headers: { range: 'bytes=7-' } }))).status, 416);
});

test('one window upgrades the schema, and a disconnected owner rolls back before handing it over', async t => {
  const f = await fixture(t);
  const app = await f.start();
  const owner = app.window;
  const other = fakeWindow();
  const db = (command, args, window = owner) => app.call('db:' + command, { path: databaseId, ...args }, window);

  assert.equal(await db('beginMigration'), true);
  db('execute', { query: 'CREATE TABLE abandoned(id)' });
  const pending = db('beginMigration', {}, other);
  assert.throws(() => db('select', { query: 'SELECT * FROM abandoned' }, other), /upgrading/);
  owner.webContents.emit('render-process-gone');
  assert.equal(await pending, true);
  assert.throws(() => db('select', { query: 'SELECT * FROM abandoned' }, other), /no such table/);
  db('execute', { query: 'CREATE TABLE stable(id TEXT PRIMARY KEY, body TEXT)' }, other);
  db('finishMigration', { commit: true }, other);
  assert.equal(await db('beginMigration', {}, owner), false);

  db('batch', { statements: [['INSERT INTO stable VALUES ($2, $1)', ['INT. BOÎTE — NOITE', 'feature'], 1]] });
  assert.throws(() => db('batch', { statements: [
    ['UPDATE stable SET body = $1', ['changed'], 1],
    ['UPDATE stable SET body = $1 WHERE id = $2', ['missing', 'unknown'], 1],
  ] }), /verification failed/);
  assert.equal(db('select', { query: 'SELECT body FROM stable WHERE id = $1', bindValues: ['feature'] })[0].body, 'INT. BOÎTE — NOITE');
  assert.throws(() => db('execute', { query: 'PRAGMA writable_schema=ON' }), /not authorized/);
  db('execute', { query: 'VACUUM' });
});

test('first launch snapshots the previous SQLite library and its assets, including committed WAL contents', async t => {
  const f = await fixture(t);
  const config = path.join(f.paths.appData, 'com.proteus.opendraft');
  const legacyData = process.platform === 'linux'
    ? path.join(f.paths.home, 'xdg-data', 'com.proteus.opendraft')
    : config;
  const oldXdg = process.env.XDG_DATA_HOME;
  if (process.platform === 'linux') {
    process.env.XDG_DATA_HOME = path.dirname(legacyData);
    t.after(() => {
      if (oldXdg === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = oldXdg;
    });
  }
  await fs.mkdir(config, { recursive: true });
  await fs.mkdir(path.join(legacyData, 'assets'), { recursive: true });
  await fs.writeFile(path.join(legacyData, 'assets', 'legacy.png'), new Uint8Array([1, 2, 3]));
  const legacy = new DatabaseSync(path.join(config, 'opendraft.db'));
  f.onClose(() => legacy.close());
  legacy.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE scripts(title); INSERT INTO scripts VALUES ('Existing screenplay')");
  assert.ok((await fs.stat(path.join(config, 'opendraft.db-wal'))).size > 0);

  const migrated = await f.start(true);
  const title = () => migrated.call('db:select', { path: databaseId, query: 'SELECT title FROM scripts' })[0].title;
  assert.equal(title(), 'Existing screenplay');
  assert.deepEqual(await migrated.call('fs:readFile', { path: 'assets/legacy.png', options: baseOptions }), new Uint8Array([1, 2, 3]));
  migrated.call('db:execute', { path: databaseId, query: "UPDATE scripts SET title='Electron screenplay'" });
  assert.equal(legacy.prepare('SELECT title FROM scripts').get().title, 'Existing screenplay');
  assert.equal(title(), 'Electron screenplay');
  const reopened = await f.start(true);
  assert.equal(reopened.call('db:select', { path: databaseId, query: 'SELECT title FROM scripts' })[0].title, 'Electron screenplay');
});
