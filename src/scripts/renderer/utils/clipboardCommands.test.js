import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pasteIntoEditor, readClipboardText } from './clipboardCommands.js';

const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const clipboardItemDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');

function navigatorWith(clipboard) {
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true });
}

afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  if (clipboardItemDescriptor) Object.defineProperty(globalThis, 'ClipboardItem', clipboardItemDescriptor);
  else delete globalThis.ClipboardItem;
  delete window.openDraft;
});

test('native text fallback keeps desktop paste available if Chromium blocks the read', async t => {
  const readClipboardTextFromHost = t.mock.fn(async () => 'FADE IN:');
  window.openDraft = { platform: 'darwin', readClipboardText: readClipboardTextFromHost };
  navigatorWith({ readText: async () => { throw new Error('Clipboard read is not allowed'); } });
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await readClipboardText(), { text: 'FADE IN:' });
  assert.equal(readClipboardTextFromHost.mock.callCount(), 1);
});

test('native HTML fallback restores the selected range before a rich paste', async t => {
  const readClipboardHtml = t.mock.fn(async () => '<p><strong>FADE IN:</strong></p>');
  const readClipboardText = t.mock.fn(async () => 'FADE IN:');
  window.openDraft = { platform: 'darwin', readClipboardHtml, readClipboardText };
  Object.defineProperty(globalThis, 'ClipboardItem', { value: class {}, configurable: true });
  navigatorWith({ read: async () => {
    editor.state.selection = { from: 1, to: 1 };
    throw new Error('Clipboard read is not allowed');
  } });
  const pasteHTML = t.mock.fn(() => true);
  const setTextSelection = t.mock.fn(() => ({ run() {} }));
  const editor = {
    state: { selection: { from: 12, to: 42 }, doc: { content: { size: 500 } } },
    chain: () => ({ focus: () => ({ setTextSelection }) }),
    view: { pasteHTML },
  };
  t.mock.method(console, 'error', () => {});

  assert.deepEqual(await pasteIntoEditor(editor), { ok: true });
  assert.deepEqual(setTextSelection.mock.calls[0].arguments, [{ from: 12, to: 42 }]);
  assert.deepEqual(pasteHTML.mock.calls[0].arguments, ['<p><strong>FADE IN:</strong></p>']);
  assert.equal(readClipboardHtml.mock.callCount(), 1);
  assert.equal(readClipboardText.mock.callCount(), 0);
});

test('browser text paste reads the Clipboard API', async () => {
  navigatorWith({ readText: async () => 'Plain text' });
  assert.deepEqual(await readClipboardText(), { text: 'Plain text' });
});
