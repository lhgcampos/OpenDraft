import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { systemFontForText } from './systemFonts.js';

afterEach(() => { delete window.openDraft; });

test('asks the desktop host for font bytes matching the exact text and style', async t => {
  const bytes = new Uint8Array([0, 1, 0, 0, 7]);
  const findSystemFont = t.mock.fn(async () => bytes);
  window.openDraft = { platform: 'darwin', findSystemFont };
  assert.equal(await systemFontForText('   ', false, true), null);
  assert.equal(findSystemFont.mock.callCount(), 0);
  assert.deepEqual(await systemFontForText('日本語', true, false), bytes);
  assert.deepEqual(findSystemFont.mock.calls[0].arguments, [{ text: '日本語', bold: true, italic: false }]);
});

test('continues export when a font is unavailable', async t => {
  const findSystemFont = t.mock.fn(async () => null);
  window.openDraft = { platform: 'darwin', findSystemFont };
  assert.equal(await systemFontForText('x', false, false), null);
  findSystemFont.mock.mockImplementationOnce(async () => { throw new Error('lookup failed'); });
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await systemFontForText('x', false, false), null);
  assert.equal(warn.mock.callCount(), 1);
});
