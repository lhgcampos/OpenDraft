const globalDescriptors = new Map();
function setGlobal(key, value) {
  if (!globalDescriptors.has(key)) globalDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
function restoreGlobals() {
  for (const [key, previous] of globalDescriptors) {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  }
  globalDescriptors.clear();
}
import { afterEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { choiceLineFor } from './Select.jsx';

afterEach(() => restoreGlobals());

const toolbarBox = { left: 505, top: 24, width: 362, height: 106 };
function stubToolbarStyle() {
  setGlobal('getComputedStyle', () => ({ paddingTop: '8px', paddingLeft: '10px', paddingRight: '10px', rowGap: '4px' }));
}
const trigger = (hasChoiceLine) => ({
  closest: (selector) => hasChoiceLine && selector === '.toolbar--choice-line'
    ? { getBoundingClientRect: () => toolbarBox }
    : null,
});

describe('Select choice line', () => {
  it('lays a toolbar pulldown across the toolbar’s second row when requested', () => {
    stubToolbarStyle();
    expect(choiceLineFor(trigger(true))).toEqual({
      left: 515, top: 24 + 8 + 44 + 4, minWidth: 342, maxWidth: 342, maxHeight: 44, line: { width: 342, height: 44 },
    });
  });

  it('leaves other pulldowns as lists', () => {
    expect(choiceLineFor(trigger(false))).toBeNull();
  });
});
