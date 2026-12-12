import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { getCurrentWindow } from './window.js';

after(() => { delete window.openDraft; });

test('responds to each close request as editing handlers come and go', async t => {
  let requestClose;
  const watchWindowClose = t.mock.fn(async () => {});
  const respondWindowClose = t.mock.fn(async () => {});
  window.openDraft = {
    watchWindowClose,
    respondWindowClose,
    onWindowCloseRequested(handler) {
      requestClose = handler;
      return () => { requestClose = undefined; };
    },
  };
  const nativeWindow = getCurrentWindow();
  const allow = await nativeWindow.onCloseRequested(() => {});
  const saving = await nativeWindow.onCloseRequested(event => { event.preventDefault(); });
  assert.deepEqual(watchWindowClose.mock.calls.map(call => call.arguments), [[{ enabled: true }]]);

  requestClose({ id: 7 });
  saving();
  requestClose({ id: 8 });
  allow();
  requestClose({ id: 9 });
  assert.deepEqual(respondWindowClose.mock.calls.map(call => call.arguments), [
    [{ id: 7, prevented: true }],
    [{ id: 8, prevented: false }],
    [{ id: 9, prevented: false }],
  ]);
});
