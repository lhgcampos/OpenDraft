import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { binaryCommandBytes, openFileBytes, readBinaryPath } from './fileOps.js';

afterEach(() => { delete window.openDraft; });

test('converts only the requested portion of the binary file response', () => {
  const whole = new Uint8Array([9, 1, 2, 9]);
  assert.deepEqual([...new Uint8Array(binaryCommandBytes(whole.subarray(1, 3)))], [1, 2]);
  assert.throws(() => binaryCommandBytes(null), /document:read returned null/);
});

test('reads a native picker selection by name and preserves its bytes', async t => {
  const path = '/Scripts/notes.wav';
  const readDocument = t.mock.fn(async () => new Uint8Array([1, 2, 255]));
  window.openDraft = {
    openFileDialog: async () => path,
    readDocument,
  };

  const opened = await openFileBytes([{ name: 'Audio', extensions: ['wav'] }]);
  assert.equal(opened.name, 'notes.wav');
  assert.deepEqual([...new Uint8Array(opened.content)], [1, 2, 255]);
  assert.deepEqual(readDocument.mock.calls[0].arguments, [{ path }]);
  assert.deepEqual([...new Uint8Array(await readBinaryPath(path))], [1, 2, 255]);
});

test('cancelling the native picker leaves the filesystem unread', async t => {
  const readDocument = t.mock.fn(async () => new Uint8Array());
  window.openDraft = { openFileDialog: async () => null, readDocument };
  assert.equal(await openFileBytes(), null);
  assert.equal(readDocument.mock.callCount(), 0);
});
