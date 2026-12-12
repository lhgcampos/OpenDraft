const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { createPreloadIpc } = require('../preload_ipc_allowlist');
const { createAppBridge } = require('./app_bridge');
const { createFilesBridge } = require('./files_bridge');
const { createLibraryBridge } = require('./library_bridge');
const { createWindowsBridge } = require('./windows_bridge');

test('preload sends named operations and supplies only event payloads to the renderer', async () => {
  const renderer = new EventEmitter();
  const calls = [];
  renderer.invoke = async (...args) => { calls.push(args); return 'screenplay'; };
  const ipc = createPreloadIpc(renderer);
  const bridge = {
    ...createAppBridge(ipc),
    ...createFilesBridge(ipc),
    ...createLibraryBridge(ipc),
    ...createWindowsBridge(ipc),
  };

  assert.equal(await bridge.readDocumentText({ path: '/Documents/Pilot.fdx' }), 'screenplay');
  assert.deepEqual(calls, [['document:readText', { path: '/Documents/Pilot.fdx' }]]);
  for (const generic of ['invoke', 'listen', 'send', 'on', 'safeInvoke', 'safeOn']) {
    assert.equal(bridge[generic], undefined);
  }
  assert.throws(() => ipc.safeInvoke('unknown:operation'), /Unknown OpenDraft IPC operation/);
  assert.throws(() => ipc.safeOn('unknown:event', () => {}), /Invalid OpenDraft IPC event subscription/);

  const responses = [];
  const unsubscribe = bridge.onWindowCloseRequested((...args) => responses.push(args));
  renderer.emit('window:closeRequested', { sender: renderer }, { id: 1 });
  unsubscribe();
  renderer.emit('window:closeRequested', { sender: renderer }, { id: 2 });
  assert.deepEqual(responses, [[{ id: 1 }]]);
});
