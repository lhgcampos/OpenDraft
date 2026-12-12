const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createIpcRegistrar } = require('./register_ipc');
const { registerAppIpc } = require('./app/register_app_ipc');
const { registerFilesIpc } = require('./files/register_files_ipc');
const { atomicWrite } = require('./files/file_io');
const { registerWindowsIpc } = require('./windows/register_windows_ipc');
const { registerLibraryIpc } = require('../data/register_library_ipc');
const { INVOKE_CHANNEL_GROUPS } = require('../preload_ipc_allowlist');

test('IPC accepts only the trusted editor main frame and object payloads', () => {
  const handlers = new Map();
  const desktopUrl = 'file:///OpenDraft/src/index.html';
  const trusted = { window: {} };
  const fromWebContents = sender => sender === trusted ? sender.window : null;
  const register = createIpcRegistrar({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    BrowserWindow: { fromWebContents },
    isTrustedWindow: window => window === trusted.window,
    isTrustedUrl: url => url === desktopUrl,
  });
  register('test:document', (window, payload) => ({ window, ...payload }));

  const operation = handlers.get('test:document');
  trusted.mainFrame = { url: desktopUrl };
  const event = { sender: trusted, senderFrame: trusted.mainFrame };
  assert.deepEqual(operation(event, { title: 'Pilot' }), { window: trusted.window, title: 'Pilot' });
  assert.throws(() => operation(event, ['invalid']), /Invalid desktop request payload/);
  assert.throws(() => operation({ ...event, senderFrame: { url: desktopUrl } }), /Untrusted desktop request/);
  assert.throws(() => operation({ ...event, sender: {} }), /Untrusted desktop request/);
  trusted.mainFrame.url = 'https://example.com/';
  assert.throws(() => operation(event), /Untrusted desktop request/);
});

test('each named preload operation has exactly one main-process handler', async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-ipc-'));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const app = {
    getPath(name) {
      return name === 'userData' ? profile : os.tmpdir();
    },
  };
  const operations = Object.values(INVOKE_CHANNEL_GROUPS).flat();
  assert.equal(new Set(operations).size, operations.length, 'duplicate preload operation');
  const registered = new Set();
  const handle = (channel, handler) => {
    assert.equal(typeof handler, 'function', channel);
    assert.ok(!registered.has(channel), `duplicate main-process handler: ${channel}`);
    registered.add(channel);
  };

  registerAppIpc(handle, { app });
  await registerFilesIpc(handle, { app });
  registerWindowsIpc(handle, {});
  await registerLibraryIpc(handle, { app, importLegacy: false });
  assert.deepEqual([...registered].sort(), operations.sort());
});

test('a rejected atomic replacement leaves the original bytes and no temp file', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'opendraft-atomic-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'original.fdx');
  await fs.writeFile(filename, '<FinalDraft/>');

  await assert.rejects(atomicWrite(filename, 'replacement', 0o600, () => {
    throw new Error('Destination changed');
  }), /Destination changed/);

  assert.equal(await fs.readFile(filename, 'utf8'), '<FinalDraft/>');
  assert.deepEqual(await fs.readdir(directory), ['original.fdx']);
  await atomicWrite(filename, '<FinalDraft Version="5"/>');
  assert.equal(await fs.readFile(filename, 'utf8'), '<FinalDraft Version="5"/>');
});
