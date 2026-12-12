import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { collectDiagnostics, detectOs, formatReport } from './diagnostics.js';
import { useStorageStatusStore } from '../stores/storageStatusStore.js';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

afterEach(() => {
  Object.defineProperty(globalThis, 'window', originalWindow);
  delete window.openDraft;
  useStorageStatusStore.getState().setMode('unknown');
});

test('diagnostic report stays useful when browser display data cannot be collected', async () => {
  Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true });
  useStorageStatusStore.getState().setMode('file-fallback', 'Project library unavailable');
  const report = await collectDiagnostics();
  assert.equal(report.display, null);
  assert.equal(report.storageMode, 'file-fallback');
  assert.match(formatReport(report), /Storage error: Project library unavailable/);
  assert.doesNotMatch(formatReport(report), /Display and posture/);
});

test('reads desktop build and library paths via the named preload methods', async () => {
  window.openDraft = {
    platform: 'darwin',
    getAppVersion: async () => '9.8.7',
    getLibraryDirectory: async () => '/profile/library',
  };
  useStorageStatusStore.getState().setMode('project-files');
  const report = await collectDiagnostics();
  assert.equal(report.appVersion, '9.8.7');
  assert.equal(report.appDataDir, '/profile/library');
  assert.equal(report.projectLibraryPath, '/profile/library/projects');
  assert.match(formatReport(report), /Project library path: \/profile\/library\/projects/);
});

test('recognizes iOS reports and uses touch capability to distinguish iPadOS and macOS', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.equal(detectOs('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', 5), 'iOS');
  assert.equal(detectOs('Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X)', 5), 'iPadOS');
  assert.equal(detectOs(mac, 5), 'iPadOS');
  assert.equal(detectOs(mac, 0), 'macOS 10.15.7');
});

test('keeps Android, Windows and Linux diagnostics', () => {
  assert.equal(detectOs('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), 'Android');
  assert.equal(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), 'Windows 10/11 (x64)');
  assert.equal(detectOs('Mozilla/5.0 (X11; Linux x86_64)', 0), 'Linux');
});
