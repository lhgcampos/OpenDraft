import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { confirmAction } from './confirmAction.js';

afterEach(() => {
  delete window.openDraft;
  delete window.confirm;
});

test('asks for desktop confirmation through preload', async t => {
  const confirmDialog = t.mock.fn(async () => true);
  window.openDraft = { confirmDialog };
  assert.equal(await confirmAction('Delete screenplay?'), true);
  assert.deepEqual(confirmDialog.mock.calls[0].arguments, [{
    message: 'Delete screenplay?',
    options: { title: 'OpenDraft', kind: 'warning', okLabel: 'OK', cancelLabel: 'Cancel' },
  }]);
});

test('does not apply the action if the native dialog fails', async t => {
  window.openDraft = { confirmDialog: async () => { throw new Error('dialog failed'); } };
  const error = t.mock.method(console, 'error', () => {});
  assert.equal(await confirmAction('Delete screenplay?'), false);
  assert.equal(error.mock.callCount(), 1);
});

test('uses the browser confirmation when no preload is available', async t => {
  window.confirm = t.mock.fn(() => false);
  assert.equal(await confirmAction('Delete screenplay?'), false);
  assert.deepEqual(window.confirm.mock.calls[0].arguments, ['Delete screenplay?']);
});
