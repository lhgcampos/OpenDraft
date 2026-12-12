import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
let testRun = 0;

afterEach(() => {
  Object.defineProperty(Intl, 'Segmenter', descriptor);
});

async function loadMenu(testContext) {
  const run = ++testRun;
  const { graphemeSegmenter } = await import(`./textSegmentation.js?run=${run}`);
  const segmentation = mock.module('./textSegmentation.js', { namedExports: { graphemeSegmenter } });
  testContext.after(() => segmentation.restore());
  return (await import(`./menuKeyboard.js?run=${run}`)).menuSearchKey;
}

describe('menu typeahead without Intl.Segmenter', () => {
  for (const key of ['a', 'é', '😀', 'क', 'ि', 'कि', 'E\u0301', 'e\u0301\u0323']) {
    it(`accepts printable key ${key}`, async t => {
      Reflect.deleteProperty(Intl, 'Segmenter');
      const menuSearchKey = await loadMenu(t);
      assert.equal(menuSearchKey(key), true);
    });
  }

  for (const key of ['', ' ', '\n', 'Dead', 'Shift', 'ArrowDown', 'ab', 'क्ष', 'e' + '\u0301'.repeat(4)]) {
    it(`rejects unsupported key ${JSON.stringify(key)}`, async t => {
      Reflect.deleteProperty(Intl, 'Segmenter');
      const menuSearchKey = await loadMenu(t);
      assert.equal(menuSearchKey(key), false);
    });
  }

  it('creates one available segmenter for repeated key events', async t => {
    const NativeSegmenter = Intl.Segmenter;
    let calls = 0;
    class CountingSegmenter extends NativeSegmenter {
      constructor(...args) {
        super(...args);
        calls++;
      }
    }
    Object.defineProperty(Intl, 'Segmenter', { ...descriptor, value: CountingSegmenter });
    const menuSearchKey = await loadMenu(t);
    for (const key of ['a', 'कि', 'क्ष', 'e\u0301']) assert.equal(menuSearchKey(key), true);
    assert.equal(calls, 1);
  });
});
