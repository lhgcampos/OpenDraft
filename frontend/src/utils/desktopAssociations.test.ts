import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

interface FileAssociation {
  ext: string;
  rank?: string;
}

const config = load(readFileSync(new URL('../../../electron-builder.yml', import.meta.url), 'utf8')) as {
  mac: { fileAssociations: FileAssociation[] };
  win: { fileAssociations: FileAssociation[] };
};
const windowsHooks = readFileSync(new URL('../../../electron/windows-associations.nsh', import.meta.url), 'utf8');
const external = ['fdx', 'fountain', 'fadein', 'highland', 'wdz', 'celtx', 'osf'];

describe('desktop file associations', () => {
  it('declares OpenDraft and screenplay formats with the intended macOS ranks', () => {
    const entries = config.mac.fileAssociations;
    expect(entries.filter(entry => entry.rank === 'Owner').map(entry => entry.ext)).toEqual(['odraft']);
    expect(entries.filter(entry => entry.rank === 'Alternate').map(entry => entry.ext)).toEqual(external);
  });

  it('registers alternate formats only in the Windows Open With menu', () => {
    expect(config.win.fileAssociations.map(entry => entry.ext)).toEqual(['odraft']);
    const installed = [...windowsHooks.matchAll(/OpenDraftRegisterAlternate (\w+) "/g)].map(match => match[1]);
    const uninstalled = [...windowsHooks.matchAll(/^\s+!insertmacro OpenDraftUnregisterAlternate (\w+)$/gm)].map(match => match[1]);
    expect(installed).toEqual(external);
    expect(uninstalled).toEqual(external);
    expect(windowsHooks).toContain('OpenWithProgids');
    expect(windowsHooks).not.toContain('UserChoice');
  });
});
