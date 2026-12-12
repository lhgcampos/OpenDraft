import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { availableMonitorsOnDesktop, canQueryMonitors } from './desktopWindowApi.js';

afterEach(() => { delete window.openDraft; });

test('browser callers can query the desktop API without requesting native monitors', async () => {
  assert.equal(canQueryMonitors(), false);
  assert.deepEqual(await availableMonitorsOnDesktop(), []);
});

test('native monitor queries use the named preload operation', async t => {
  const displays = [{ position: { x: 0, y: 0 }, size: { width: 1280, height: 800 }, scaleFactor: 1 }];
  const listMonitors = t.mock.fn(async () => displays);
  window.openDraft = { platform: 'darwin', listMonitors };
  assert.equal(canQueryMonitors(), true);
  assert.deepEqual(await availableMonitorsOnDesktop(), displays);
  assert.equal(listMonitors.mock.callCount(), 1);
});
