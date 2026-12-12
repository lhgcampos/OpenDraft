import { setBrowserGlobal, restoreBrowserGlobals } from '../../test/browserGlobals.js';
import { afterEach, beforeEach, it } from 'node:test';
import { expect } from 'expect';
import { DEFAULT_SETTINGS, forgetSettings, loadSettings, saveSettings } from "./settings.js";
beforeEach(() => {
  const data = new Map();
  setBrowserGlobal('localStorage', { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) });
});
afterEach(() => restoreBrowserGlobals());
it('defaults to local and remembers device-only preferences until forgotten', () => {
  expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  const choices = { engine: 'browser' , language: 'pl', commands: true };
  saveSettings(choices); expect(loadSettings()).toEqual(choices);
  forgetSettings(); expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
});
it('recovers from malformed stored preferences', () => {
  localStorage.setItem('opendraft:addon:dictation', 'null');
  expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  localStorage.setItem('opendraft:addon:dictation', '{"engine":"remote","language":42,"commands":"true"}');
  expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
});
