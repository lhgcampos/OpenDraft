import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { claimOpenDocument, findWindowWithDocument, markDocumentShowing, scriptOpenAnywhere } from './openDocuments.js';

const key = 'opendraft:open-documents';
const script = 'script:p/s';

function selectWindow(label) {
  window.openDraft = {
    label,
    listEditorWindows: async () => [
      { label: 'main', title: 'Script' },
      { label: 'main-2', title: 'Other' },
      { label: 'panel-main-navigator-1', title: 'Navigator' },
    ],
  };
}

beforeEach(() => localStorage.removeItem(key));
afterEach(() => {
  delete window.openDraft;
  localStorage.removeItem(key);
});

test('a panel cannot claim a second copy of its owner document', () => {
  selectWindow('main');
  claimOpenDocument(script, 'Script');
  const before = localStorage.getItem(key);
  selectWindow('panel-main-navigator-1');
  claimOpenDocument(script, 'Navigator');
  assert.equal(localStorage.getItem(key), before);
});

test('only another live editor window guards an already open script', async () => {
  selectWindow('main-2');
  localStorage.setItem(key, JSON.stringify([{ window: 'panel-main-navigator-1', key: script, title: 'Navigator', at: 1 }]));
  assert.equal(await findWindowWithDocument(script), null);
  localStorage.setItem(key, JSON.stringify([{ window: 'main', key: script, title: 'Script', at: 1 }]));
  assert.deepEqual(await findWindowWithDocument(script), { window: 'main', title: 'Script' });
  assert.equal(await scriptOpenAnywhere('p', 's'), true);
});

test('counts independently mounted editors while they are showing a script', async () => {
  selectWindow('main');
  assert.equal(await scriptOpenAnywhere('p', 's'), false);
  const first = markDocumentShowing('p', 's');
  const second = markDocumentShowing('p', 's');
  assert.equal(await scriptOpenAnywhere('p', 's'), true);
  first();
  first();
  assert.equal(await scriptOpenAnywhere('p', 's'), true);
  second();
  assert.equal(await scriptOpenAnywhere('p', 's'), false);
});
