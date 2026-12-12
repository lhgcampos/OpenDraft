import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { platformFetch } from './platform.js';

afterEach(() => { delete window.openDraft; });

test('desktop screenplay data does not leave through the browser transport', async t => {
  window.openDraft = { platform: 'darwin' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected fetch'); });
  await assert.rejects(platformFetch('https://example.org/api/scripts', {
    method: 'POST',
    body: 'Private draft',
  }), /Online services are disabled/);
  assert.equal(fetch.mock.callCount(), 0);
});
