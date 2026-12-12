import { describe, it } from 'node:test';
import { expect } from 'expect';
import pkg from '../../../../package.json' with { type: 'json' };

const config = pkg.build;

const external = ['fdx', 'fountain', 'fadein', 'highland', 'wdz', 'celtx', 'osf'];

describe('desktop file associations', () => {
  it('declares OpenDraft and screenplay formats with the intended macOS ranks', () => {
    const entries = config.mac.fileAssociations;
    expect(entries.filter(entry => entry.rank === 'Owner').map(entry => entry.ext)).toEqual(['odraft']);
    expect(entries.filter(entry => entry.rank === 'Alternate').map(entry => entry.ext)).toEqual(external);
  });

  it('defines an unpacked Windows build with OpenDraft screenplay support', () => {
    expect(config.win.target).toEqual(['dir']);
    expect(config.win.fileAssociations.map(entry => entry.ext)).toEqual(['odraft']);
  });
});
