import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { platformFetch } from './platform.js';

afterEach(() => { delete window.openDraft; });

test('keeps caller headers and bytes on browser requests', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  const body = new FormData();
  body.append('file', new Blob([new Uint8Array([137, 80, 78, 71])]), 'picture.png');
  const url = 'https://example.org/api/projects/pictures';
  const options = { method: 'PUT', headers: new Headers({ 'X-Device-Id': 'browser-one' }), body };

  assert.equal((await platformFetch(url, options)).status, 204);
  assert.deepEqual(fetch.mock.calls[0].arguments, [url, options]);
});

test('desktop screenplay data does not leave through the browser transport', async t => {
  window.openDraft = { platform: 'darwin' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected fetch'); });
  await assert.rejects(platformFetch('https://example.org/api/scripts', {
    method: 'POST',
    body: 'Private draft',
  }), /Online services are disabled/);
  assert.equal(fetch.mock.callCount(), 0);
});
