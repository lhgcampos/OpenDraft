const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { registerFilesIpc } = require('./register_files_ipc');

const baseOptions = { relativeToLibrary: true, recursive: true };

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-storage-')));
  const paths = {
    userData: path.join(root, 'profile'),
    documents: path.join(root, 'Documents'),
    home: root,
  };
  await fs.mkdir(paths.documents);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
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
    choose(file) { selection = file; },
    async start() {
      const handlers = new Map();
      const storage = await registerFilesIpc((channel, handler) => handlers.set(channel, handler), desktop);
      return { ...storage, call: (name, args = {}) => handlers.get(name)({}, args) };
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
  await assert.rejects(app.call('document:readText', { path: original }), /Choose this file/);

  f.choose(folder);
  assert.equal(await app.call('dialog:open', { options: { directory: true } }), folder);
  assert.equal(await app.call('document:readText', { path: original }), 'Opening scene.');
  if (process.platform !== 'win32') {
    const alias = path.join(folder, 'escape.fdx');
    await fs.symlink(external, alias);
    await assert.rejects(app.call('document:readText', { path: alias }), /Choose this file/);
    assert.deepEqual((await app.call('directory:list', { path: folder })).map(entry => entry.name), ['opening.fdx']);

    const internal = path.join(folder, 'link.fdx');
    const renamedLink = path.join(folder, 'renamed-link.fdx');
    await fs.symlink('opening.fdx', internal);
    await app.call('document:rename', { from: internal, to: renamedLink });
    assert.equal(await fs.readlink(renamedLink), 'opening.fdx');
    await app.call('document:delete', { path: renamedLink });
    assert.equal(await fs.readFile(original, 'utf8'), 'Opening scene.');
  }
  await assert.rejects(app.call('document:delete', { path: folder }), /ordinary file/);

  const restarted = await f.start();
  assert.equal(await restarted.call('document:readText', { path: original }), 'Opening scene.');
  await assert.rejects(restarted.call('document:readText', { path: external }), /Choose this file/);

  const occupied = path.join(folder, 'occupied.fdx');
  await fs.writeFile(occupied, 'Protected screenplay');
  await assert.rejects(restarted.call('document:rename', { from: original, to: occupied }), /already exists/);
  assert.equal(await fs.readFile(occupied, 'utf8'), 'Protected screenplay');
  const renamed = path.join(folder, 'renamed.fdx');
  await restarted.call('document:rename', { from: original, to: renamed });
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
    await app.call('document:writeText', { path: file, contents: 'New screenplay' });
    assert.equal(await fs.readFile(file, 'utf8'), 'New screenplay');
  }

  const entries = await app.call('sourceBackup:list');
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].name, entries[1].name);
  assert.deepEqual(new Set(entries.map(item => item.sourcePath)), new Set([a, b]));
  const restored = await app.call('sourceBackup:read', { name: entries.find(item => item.sourcePath === a).name });
  assert.equal(Buffer.from(restored).toString(), 'Version A');
  await assert.rejects(app.call('sourceBackup:read', { name: '../opendraft.db' }), /Invalid backup/);

  const backupFolder = path.join(f.paths.documents, 'OpenDraft Backups', 'Feature');
  await app.call('directory:ensure', { path: backupFolder });
  const snapshot = path.join(backupFolder, 'snapshot.odraft');
  await app.call('document:writeText', { path: snapshot, contents: '{"content":"draft"}' });
  assert.equal(await app.call('document:readText', { path: snapshot }), '{"content":"draft"}');
  assert.ok((await app.call('directory:probe', { path: backupFolder })).writable);
  assert.deepEqual(await fs.readdir(backupFolder), ['snapshot.odraft']);
});

test('library attachments support binary IPC and ranged asset streaming', async t => {
  const f = await fixture(t);
  const app = await f.start();
  const library = await app.call('path:libraryDirectory');
  await app.call('libraryFile:createDirectory', { path: 'scratch-assets', options: baseOptions });
  const relative = 'scratch-assets/clip.mp3';
  const bytes = new Uint8Array([0, 1, 2, 3, 4, 5]);
  await app.call('libraryFile:write', { path: relative, contents: bytes, options: baseOptions });
  assert.deepEqual(await app.call('libraryFile:read', { path: relative, options: baseOptions }), bytes);
  await assert.rejects(app.call('libraryFile:read', { path: 'opendraft.db', options: baseOptions }), /outside the library/);

  const asset = 'opendraft-asset://local/?path=' + encodeURIComponent(path.join(library, relative));
  const response = await app.serveAsset(new Request(asset, { headers: { range: 'bytes=2-4' } }));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Range'), 'bytes 2-4/6');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([2, 3, 4]));
  assert.equal((await app.serveAsset(new Request(asset, { headers: { range: 'bytes=7-' } }))).status, 416);
});
