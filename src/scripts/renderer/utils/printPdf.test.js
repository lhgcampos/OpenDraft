import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { printPDFBytes } from './printPdf.js';

afterEach(() => { delete window.openDraft; });

const bytes = new Uint8Array([37, 80, 68, 70]);

function desktop(t, openPrintFile = async () => {}) {
  const bridge = {
    createLibraryDirectory: t.mock.fn(async () => {}),
    writeLibraryFile: t.mock.fn(async () => {}),
    getLibraryDirectory: async () => '/data',
    joinFilePath: async ({ parts }) => parts.join('/'),
    openPrintFile: t.mock.fn(openPrintFile),
  };
  window.openDraft = bridge;
  return bridge;
}

test('saves the rendered selection to the managed print folder and opens the system viewer', async t => {
  const ipc = desktop(t);
  assert.equal(await printPDFBytes(bytes, 'Sides.pdf', true), 'opened-externally');
  assert.deepEqual(ipc.createLibraryDirectory.mock.calls[0].arguments, [
    { path: 'print', options: { relativeToLibrary: true, recursive: true } },
  ]);
  assert.deepEqual(ipc.writeLibraryFile.mock.calls[0].arguments, [
    { path: 'print/Sides.pdf', contents: bytes, options: { relativeToLibrary: true } },
  ]);
  assert.deepEqual(ipc.openPrintFile.mock.calls[0].arguments, [{ path: '/data/print/Sides.pdf' }]);
});

test('reports viewer failure to the print command', async t => {
  desktop(t, async () => { throw new Error('The viewer could not open the file'); });
  await assert.rejects(printPDFBytes(bytes, 'Sides.pdf', true), /The viewer could not open the file/);
});
