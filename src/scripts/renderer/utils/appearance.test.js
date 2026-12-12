import { format as formatTestName } from 'node:util';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect } from 'expect';
import {
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  readAppearance,
  saveAppearance,
  themeOf,

} from "./appearance.js";

function fakeRoot() {
  const attrs = {};
  return { attrs, setAttribute: (k, v) => { attrs[k] = v; } };
}

describe('appearance', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => spies.restoreAllMocks());

  for (const row of ['light', 'dark', 'dark-pages']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('remembers %s').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((a) => {
    saveAppearance(a);
    expect(readAppearance()).toBe(a);
  })(...values));
};

  it('reads what older versions saved', () => {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, 'light');
    expect(readAppearance()).toBe('light');
    localStorage.setItem(APPEARANCE_STORAGE_KEY, 'dark');
    expect(readAppearance()).toBe('dark');
  });

  it('falls back to dark for a missing or unknown value', () => {
    expect(readAppearance()).toBe('dark');
    localStorage.setItem(APPEARANCE_STORAGE_KEY, 'sepia');
    expect(readAppearance()).toBe('dark');
  });

  it('keeps data-theme light/dark so existing rules still match', () => {
    const root = fakeRoot();
    applyAppearance('dark-pages', root);
    expect(root.attrs).toEqual({ 'data-theme': 'dark', 'data-dark-pages': 'on' });
    applyAppearance('light', root);
    expect(root.attrs).toEqual({ 'data-theme': 'light', 'data-dark-pages': 'off' });
    applyAppearance('dark', root);
    expect(root.attrs).toEqual({ 'data-theme': 'dark', 'data-dark-pages': 'off' });
    expect(themeOf('dark-pages')).toBe('dark');
  });

  it('survives storage that throws', () => {
    spies.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    spies.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    spies.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => saveAppearance('light')).not.toThrow();
    expect(readAppearance()).toBe('dark');
  });
});
