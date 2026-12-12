import { format as formatTestName } from 'node:util';
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { parseDictation } from './dictation.js';
describe('screenplay voice commands', () => {
  it('dictates literally unless commands are explicitly enabled', () => {
    expect(parseDictation('new scene')).toEqual({ kind: 'text', text: 'new scene' });
  });
  for (const row of ['NEW SCENE', 'new scene.', 'New Scene!']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('recognizes a whole command: %s', ...values), () => (value => {
    expect(parseDictation(value, true)).toEqual({ kind: 'element', type: 'sceneHeading', text: '' });
  })(...values));
};
  it('creates a character cue without losing the name', () => {
    expect(parseDictation('character Sarah.', true)).toEqual({ kind: 'element', type: 'character', text: 'SARAH' });
  });
  for (const row of ['We need a new scene.', 'The character Sarah leaves.', 'new scene interior kitchen', 'character']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('does not treat ordinary dialogue as a command: %s', ...values), () => (value => {
    expect(parseDictation(value, true)).toEqual({ kind: 'text', text: value });
  })(...values));
};
  it('has a literal escape for command words', () => {
    expect(parseDictation('literal new scene', true)).toEqual({ kind: 'text', text: 'new scene' });
  });
  it('supports paragraph and element commands', () => {
    expect(parseDictation('new paragraph', true)).toEqual({ kind: 'paragraph' });
    for (const type of ['action', 'dialogue', 'transition', 'parenthetical']) expect(parseDictation(type, true)).toEqual({ kind: 'element', type, text: '' });
  });
  it('ignores empty results', () => { expect(parseDictation('  ', true)).toBeNull(); });
});
