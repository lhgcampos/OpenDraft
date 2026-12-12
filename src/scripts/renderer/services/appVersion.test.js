import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import release from '../../../../package.json' with { type: 'json' };

afterEach(() => { delete window.openDraft; });

test('uses the release configuration in a browser', async () => {
  const app = await import('./appVersion.js?browser');
  assert.equal(app.getAppVersion(), release.version);
  assert.equal(await app.readAppVersion(), release.version);
});

test('shares native packaging version lookup and keeps its result', async t => {
  const getAppVersion = t.mock.fn(async () => '9.8.7');
  window.openDraft = { getAppVersion };
  const app = await import('./appVersion.js?packaging');
  assert.deepEqual(await Promise.all([app.readAppVersion(), app.readAppVersion()]), ['9.8.7', '9.8.7']);
  assert.equal(app.getAppVersion(), '9.8.7');
  assert.equal(await app.readAppVersion(), '9.8.7');
  assert.equal(getAppVersion.mock.callCount(), 1);
});

test('retrieves the native version on retry after a missing or failed response', async t => {
  const getAppVersion = t.mock.fn(async () => '8.0.1');
  getAppVersion.mock.mockImplementationOnce(async () => { throw new Error('IPC unavailable'); });
  getAppVersion.mock.mockImplementationOnce(async () => '  ', 1);
  window.openDraft = { getAppVersion };
  const app = await import('./appVersion.js?retry');
  assert.equal(await app.readAppVersion(), release.version);
  assert.equal(await app.readAppVersion(), release.version);
  assert.equal(await app.readAppVersion(), '8.0.1');
});
