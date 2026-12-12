/**
 * Element numbers in the editor (editor/extensions/ElementNumbers).
 *
 * The labels are decorations computed from the whole document, so inserting a
 * line must renumber every line below it — the sibling-staleness bug
 * avCueDecorations.test.ts guards against for AV shots — and the format's
 * numbering, which is not in the document, must be able to ask for a recount.
 */
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { EditorState, } from '@tiptap/pm/state';


import { testSchema, doc, block } from '../test/screenplaySchema.js';
import {
  ElementNumbers, elementNumbersPluginKey, ELEMENT_NUMBERS_REFRESH,
} from './extensions/ElementNumbers.js';


function stateFor(json, opts) {
  const plugins = (ElementNumbers.config.addProseMirrorPlugins ).call(
    { name: 'elementNumbers', options: opts, storage: {}, editor: null } ,
  );
  return EditorState.create({ doc: testSchema.nodeFromJSON(json), schema: testSchema, plugins });
}

/** [text of the numbered node, its label], in document order. */
function labelsOf(state) {
  const set = elementNumbersPluginKey.getState(state) ;
  return set.find().map((deco) => {
    const d = deco ;
    return [state.doc.nodeAt(d.from)?.textContent ?? '', d.type.attrs['data-element-number']];
  });
}

const DIALOGUE = { dialogue: { enabled: true, resetOn: [] } };

describe('ElementNumbers decorations', () => {
  it('numbers the elements the format numbers', () => {
    const s = stateFor(doc(block('character', 'A'), block('dialogue', 'one'), block('character', 'B'), block('dialogue', 'two')),
      { getRules: () => DIALOGUE, getSceneNumbersVisible: () => false });
    expect(labelsOf(s)).toEqual([['one', '1'], ['two', '2']]);
  });

  it('renumbers every line below an inserted one', () => {
    const s = stateFor(doc(block('dialogue', 'one'), block('dialogue', 'two'), block('dialogue', 'three')),
      { getRules: () => DIALOGUE, getSceneNumbersVisible: () => false });
    const fresh = testSchema.nodes.dialogue.create(null, testSchema.text('new'));
    const next = s.apply(s.tr.insert(0, fresh));
    expect(labelsOf(next)).toEqual([['new', '1'], ['one', '2'], ['two', '3'], ['three', '4']]);
  });

  it('draws nothing and walks nothing when the format numbers nothing', () => {
    let walked = 0;
    const s = stateFor(doc(block('dialogue', 'one')), {
      getRules: () => { walked++; return {}; },
      getSceneNumbersVisible: () => false,
    });
    expect(labelsOf(s)).toEqual([]);
    // A cursor move is not a change: the rules are not even asked for again.
    const before = walked;
    s.apply(s.tr.setMeta('anything', true));
    expect(walked).toBe(before);
  });

  it('recounts on a refresh when the format changes, not before', () => {
    let rules = {};
    const s = stateFor(doc(block('dialogue', 'one')), { getRules: () => rules, getSceneNumbersVisible: () => false });
    expect(labelsOf(s)).toEqual([]);
    rules = DIALOGUE;
    expect(labelsOf(s.apply(s.tr.setMeta('unrelated', true)))).toEqual([]);
    expect(labelsOf(s.apply(s.tr.setMeta(ELEMENT_NUMBERS_REFRESH, true)))).toEqual([['one', '1']]);
  });

  it('keeps the document itself untouched', () => {
    const json = doc(block('dialogue', 'one'));
    const s = stateFor(json, { getRules: () => DIALOGUE, getSceneNumbersVisible: () => false });
    expect(s.doc.toJSON()).toEqual(testSchema.nodeFromJSON(json).toJSON());
    expect(JSON.stringify(s.doc.toJSON())).not.toContain('elementNumber');
  });

  it('marks an inline number with its own attribute, so it is drawn on the line and not in the margin', () => {
    const panel = (text) => ({
      type: 'customElement',
      attrs: { customTypeId: 'panel', customLabel: 'Panel' },
      ...(text ? { content: [{ type: 'text', text }] } : {}),
    });
    const s = stateFor(doc(panel(), block('dialogue', 'one'), panel('(WIDE)')), {
      getRules: () => ({ ...DIALOGUE, panel: { enabled: true, resetOn: [], prefix: 'PANEL ', placement: 'inline' } }),
      getSceneNumbersVisible: () => false,
    });
    const set = elementNumbersPluginKey.getState(s) ;
    const attrs = set.find().map((deco) => (deco ).type.attrs);
    expect(attrs).toEqual([
      { 'data-element-label': 'PANEL 1' },
      { 'data-element-number': '1' },
      { 'data-element-label': 'PANEL 2' },
    ]);
  });

  it('survives rules it cannot read', () => {
    const s = stateFor(doc(block('dialogue', 'one')), {
      getRules: () => { throw new Error('store not ready'); },
      getSceneNumbersVisible: () => false,
    });
    expect(labelsOf(s)).toEqual([]);
  });
});
