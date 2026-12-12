import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { getDevicePlatform } from './deviceId.js';

const macUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function simulate(userAgent, maxTouchPoints, platform) {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent, maxTouchPoints }, configurable: true });
  if (platform) window.openDraft = { platform };
  else delete window.openDraft;
}
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', originalNavigator);
  delete window.openDraft;
});

test('distinguishes a desktop-class iPad browser from a Mac browser', () => {
  simulate(macUA, 5);
  assert.equal(getDevicePlatform(), 'iOS browser');
  simulate(macUA, 0);
  assert.equal(getDevicePlatform(), 'macOS browser');
});

test('uses the native platform rather than the user agent for desktop', () => {
  simulate(macUA, 5, 'darwin');
  assert.equal(getDevicePlatform(), 'macOS (OpenDraft)');
  simulate(macUA, 0, 'linux');
  assert.equal(getDevicePlatform(), 'Linux (OpenDraft)');
  simulate(macUA, 0, 'win32');
  assert.equal(getDevicePlatform(), 'Windows (OpenDraft)');
});

test('recognizes iOS and Android browser devices', () => {
  simulate('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5);
  assert.equal(getDevicePlatform(), 'iOS browser');
  simulate('Mozilla/5.0 (Linux; Android 15; Pixel Fold)', 5);
  assert.equal(getDevicePlatform(), 'Android browser');
});
