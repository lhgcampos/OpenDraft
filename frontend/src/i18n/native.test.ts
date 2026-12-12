import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { LANGUAGE_CODES } from './languages';

const menuLabels = JSON.parse(readFileSync(new URL('../../../electron/menu-labels.json', import.meta.url), 'utf8')) as
  Record<string, Record<string, string>>;
const config = load(readFileSync(new URL('../../../electron-builder.yml', import.meta.url), 'utf8')) as {
  mac: { extendInfo: { CFBundleDevelopmentRegion: string; CFBundleLocalizations: string[] } };
};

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
