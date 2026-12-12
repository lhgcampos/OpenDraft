import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { compareScreenplayVersions, inspectScreenplay, type ScreenplayPayload } from './screenplay';

const paragraph = (type: string, text: string, attrs?: JSONContent['attrs']): JSONContent => ({
  type, attrs, content: [{ type: 'text', text }],
});
const heading = (text: string, uid?: string, sceneNumber?: string) => paragraph('sceneHeading', text, { sceneUid: uid, sceneNumber });
const document = (...content: JSONContent[]): ScreenplayPayload => ({ type: 'doc', content });

describe('embedded screenplay', () => {
  it('reports the structure, cast, production numbers and revision state', () => {
    const firstHeading = heading('INT. LAB - DAY', 'lab', '12A');
    firstHeading.attrs!.sceneDetails = { present: ['LIN'] };
    const draft = document(
      firstHeading, paragraph('character', 'ADA (V.O.)'), paragraph('dialogue', 'Hello.'),
      heading('EXT. GARDEN - NIGHT', 'garden'), paragraph('action', 'It is winter.'),
    );
    draft._revisionMode = true;
    draft._revisionColor = 'Pink';
    const inspection = inspectScreenplay(draft);
    expect(inspection.characters).toEqual(['ADA', 'LIN']);
    expect(inspection.scenes[0]).toMatchObject({
      uid: 'lab', number: '12A', heading: 'INT. LAB - DAY', location: 'LAB', timeOfDay: 'DAY',
      cast: [{ name: 'ADA', lines: 1, silent: false }, { name: 'LIN', lines: 0, silent: true }],
    });
    expect(inspection.scenes[0].blocks.map(node => node.type)).toEqual(['sceneHeading', 'character', 'dialogue']);
    expect(inspection.revisions).toMatchObject({ revisionMode: true, revisionColor: 'Pink' });
  });

  it('matches renamed and renumbered scenes by UID, and finds additions and removals', () => {
    const before = document(heading('INT. LAB - DAY', 'stable', '1'), paragraph('action', 'It is clear.'), heading('EXT. FIELD - DAY', 'removed', '2'));
    const after = document(heading('EXT. FIELD - DAY', 'added', '2'), heading('INT. OFFICE - NIGHT', 'stable', '2A'), paragraph('action', 'It is dark.'));
    expect(compareScreenplayVersions(before, after).scenes.map(change => [change.kind, change.before?.uid, change.after?.uid])).toEqual([
      ['added', undefined, 'added'], ['modified', 'stable', 'stable'], ['removed', 'removed', undefined],
    ]);
  });

  it('uses unique legacy scene keys and detects changes to revision marks', () => {
    const before = document(heading('INT. LAB - DAY', undefined, '1'), paragraph('action', 'The same words.'));
    const after = document(heading('INT. LAB - DAY', 'assigned', '1'), paragraph('action', 'The same words.'));
    expect(compareScreenplayVersions(before, after).scenes).toEqual([]);
    after.content[1].content![0].marks = [{ type: 'textStyle', attrs: { revision: 'Blue' } }];
    expect(compareScreenplayVersions(before, after).scenes.map(change => change.kind)).toEqual(['modified']);
  });
});
