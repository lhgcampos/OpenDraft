import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { saveDocumentInPlace, saveFile } from '../utils/fileOps.js';
import { fileFormat, getLastFileFailure, withFileDiagnostics } from './fileDiagnostics.js';
import { collectDiagnostics, formatReport } from './diagnostics.js';

afterEach(() => { delete window.openDraft; });

test('records native export failures by stage and retains no screenplay', async () => {
  const error = new Error('Save failed during staging: permission denied');
  window.openDraft = {
    platform: 'darwin',
    saveFileDialog: async () => '/chosen/script.fdx',
    writeDocumentText: async () => { throw error; },
  };
  await assert.rejects(saveFile('private screenplay data', 'script.fdx'), failure => failure === error);
  const failure = getLastFileFailure();
  assert.equal(failure.stage, 'staging');
  assert.equal(failure.operation, 'export');
  assert.equal(failure.format, 'fdx');
  assert.equal(failure.command, 'document:writeText');
  assert.ok(Number.isFinite(Date.parse(failure.occurredAt)));
  assert.doesNotMatch(JSON.stringify(failure), /private screenplay data|\/chosen/);
  assert.equal(Object.hasOwn(failure, 'contents'), false);

  window.openDraft.saveFileDialog = async () => null;
  assert.equal(await saveFile('other draft', 'script.fdx'), false);
  assert.deepEqual(getLastFileFailure(), failure);
});

test('keeps binary error details without retaining the bytes or guessing the stage', async () => {
  const error = new Error('Operation not permitted (os error 1)');
  window.openDraft = {
    platform: 'darwin',
    saveFileDialog: async () => '/chosen/script.pdf',
    writeDocument: async () => { throw error; },
    getAppVersion: async () => '9.8.7',
    getLibraryDirectory: async () => '/profile/library',
  };
  await assert.rejects(saveFile(new Uint8Array([255, 0, 19]), 'script.pdf'), failure => failure === error);
  const failure = getLastFileFailure();
  assert.equal(failure.stage, 'native-write');
  assert.equal(failure.command, 'document:write');
  assert.equal(failure.format, 'pdf');
  assert.doesNotMatch(JSON.stringify(failure), /255|\/chosen/);
  const text = formatReport(await collectDiagnostics());
  assert.match(text, /Version: 9\.8\.7/);
  assert.match(text, /Command: document:write/);
  assert.match(text, /\(os error 1\)/);
});

test('records a rejected in-place write and returns independent bounded snapshots', async () => {
  window.openDraft = {
    platform: 'darwin',
    writeDocumentText: async () => { throw new Error('Save failed during replacement: denied'); },
  };
  await assert.rejects(saveDocumentInPlace('/selected/draft.odraft', '{}'), /replacement/);
  assert.equal(getLastFileFailure().operation, 'save-in-place');
  assert.equal(getLastFileFailure().stage, 'replacement');
  const context = { operation: 'export', format: 'txt', stage: 'download' };
  await assert.rejects(withFileDiagnostics(context, () => { throw new Error('x'.repeat(10000)); }));
  const first = getLastFileFailure();
  assert.equal(first.message.length, 2048);
  first.stage = 'backup';
  assert.equal(getLastFileFailure().stage, 'download');
});

test('extracts only a document extension from a selected path', () => {
  assert.equal(fileFormat('/a.folder/no-extension'), 'unknown');
  assert.equal(fileFormat('C:\\folder\\Script.FDX'), 'fdx');
  assert.equal(fileFormat('/folder/script.pdf'), 'pdf');
});
