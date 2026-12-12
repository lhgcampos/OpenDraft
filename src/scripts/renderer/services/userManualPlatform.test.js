import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { dropOtherPlatformText } from './userManual.js';

afterEach(() => { delete window.openDraft; });

function shown(platform) {
  if (platform) window.openDraft = { platform };
  const blocks = ['android', 'apple'];
  const root = {
    querySelectorAll(selector) {
      const block = /^\[data-platform="(\w+)"\]$/.exec(selector)?.[1];
      return blocks.includes(block)
        ? [{ remove: () => blocks.splice(blocks.indexOf(block), 1) }]
        : [];
    },
  };
  dropOtherPlatformText(root);
  return blocks;
}

test('browser manual keeps text about both mobile platforms', () => {
  assert.deepEqual(shown(), ['android', 'apple']);
});

test('macOS app manual filters Android text', () => {
  assert.deepEqual(shown('darwin'), ['apple']);
});

test('other desktop apps keep both platforms in their manual', () => {
  assert.deepEqual(shown('win32'), ['android', 'apple']);
  assert.deepEqual(shown('linux'), ['android', 'apple']);
});
