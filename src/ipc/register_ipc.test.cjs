const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createIpcRegistrar } = require('./register_ipc');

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
