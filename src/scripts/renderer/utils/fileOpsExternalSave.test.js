import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { afterEach, beforeEach, test } from 'node:test';
import { saveDocumentInPlace, saveFile } from './fileOps.js';
import { ExternalSaveCancelled, forgetOwnWrite, useExternalSaveReview } from '../services/externalSave.js';
import './importScreenplay.js';

const source = '/Original.fountain';
const contents = 'INT. ROOM - DAY\n\nEdited.';
let destination;
let modified;
let writes;

beforeEach(() => {
  destination = '/Copy.fountain';
  modified = 100;
  writes = [];
  forgetOwnWrite(source);
  window.openDraft = {
    saveFileDialog: async () => destination,
    isSameDocumentFile: async ({ first, second }) => first === second,
    statDocumentPath: async () => ({ exists: true, modified_ms: modified }),
    writeDocumentText: async ({ path, backup }) => {
      writes.push({ path, backup });
      modified++;
    },
  };
});

afterEach(() => {
  delete window.openDraft;
  useExternalSaveReview.setState({ queue: [] });
});

async function answer(choice, approval) {
  for (let attempts = 0; attempts < 100 && useExternalSaveReview.getState().queue.length === 0; attempts++) {
    await tick();
  }
  assert.equal(useExternalSaveReview.getState().queue.length, 1);
  useExternalSaveReview.getState().answer(choice);
  return approval;
}

test('cancelling external-save consent leaves the source intact', async () => {
  const save = saveDocumentInPlace(source, contents);
  const rejected = assert.rejects(save, ExternalSaveCancelled);
  await answer('cancel', rejected);
  assert.deepEqual(writes, []);
});

test('save a copy cannot overwrite the source', async () => {
  destination = source;
  const save = saveDocumentInPlace(source, contents);
  const rejected = assert.rejects(save, /Choose a different destination/);
  await answer('copy', rejected);
  assert.deepEqual(writes, []);
});

test('save a copy writes a separate file and leaves the source attached to the editor', async () => {
  const save = saveDocumentInPlace(source, contents);
  const rejected = assert.rejects(save, { copySaved: true });
  await answer('copy', rejected);
  assert.deepEqual(writes, [{ path: destination, backup: undefined }]);
});

test('backs up the first approved write and writes subsequent local edits directly', async () => {
  await answer('overwrite', saveDocumentInPlace(source, contents));
  await saveDocumentInPlace(source, contents, { background: true });
  assert.deepEqual(writes, [
    { path: source, backup: true },
    { path: source, backup: false },
  ]);
  modified++;
  await assert.rejects(saveDocumentInPlace(source, contents, { background: true }), ExternalSaveCancelled);
  await answer('overwrite', saveDocumentInPlace(source, contents));
  assert.deepEqual(writes.at(-1), { path: source, backup: true });
});

test('native Save As uses dialog consent and the default backup rule', async () => {
  destination = source;
  assert.equal(await saveFile(contents, 'Original.fountain'), true);
  assert.equal(useExternalSaveReview.getState().queue.length, 0);
  assert.deepEqual(writes, [{ path: source, backup: undefined }]);
});
