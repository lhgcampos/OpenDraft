import { describe, it } from 'node:test';
import { expect } from 'expect';
import { readFileSync } from 'node:fs';
import pkg from '../../../../package.json' with { type: 'json' };
const config = pkg.build;
import { LANGUAGE_CODES } from './languages.js';

const menuLabels = JSON.parse(readFileSync(new URL('../../../shared/desktop_menu_labels.json', import.meta.url), 'utf8'))




describe('macOS language declarations', () => {
  it('declares every shipped language and uses English as its development region', () => {
    const { CFBundleLocalizations, CFBundleDevelopmentRegion } = config.mac.extendInfo;
    expect([...CFBundleLocalizations].sort()).toEqual([...LANGUAGE_CODES].sort());
    expect(CFBundleDevelopmentRegion).toBe('en');
  });

  it('ships a complete menu translation for each language', () => {
    expect(Object.keys(menuLabels).sort()).toEqual([...LANGUAGE_CODES].sort());
    for (const labels of Object.values(menuLabels)) {
      expect(Object.keys(labels).sort()).toEqual(Object.keys(menuLabels.en).sort());
      expect(Object.values(labels).every(label => label.trim())).toBe(true);
    }
  });
});
