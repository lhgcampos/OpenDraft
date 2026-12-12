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
function stubDom(classes) {
  setGlobal('document', { documentElement: { classList: { contains: (c) => classes.includes(c) } } });
  setGlobal('getComputedStyle', () => ({ paddingTop: '8px', paddingLeft: '10px', paddingRight: '10px', rowGap: '4px' }));
}
const trigger = (inToolbar, laptop = false) => ({
  closest: () => (inToolbar ? { classList: { contains: (name) => laptop && name === 'toolbar--laptop' }, getBoundingClientRect: () => toolbarBox } : null),
}) ;

describe('Select choice line (book or laptop toolbar)', () => {
  it('lays a toolbar pulldown across the toolbar\'s second row', () => {
    stubDom(['foldable', 'fold-book']);
    expect(choiceLineFor(trigger(true))).toEqual({
      left: 515, top: 24 + 8 + 44 + 4, minWidth: 342, maxWidth: 342, maxHeight: 44, line: { width: 342, height: 44 },
    });
  });

  it('uses the measured laptop toolbar row even when it moves above the crease', () => {
    stubDom(['foldable', 'fold-laptop']);
    expect(choiceLineFor(trigger(true, true))).toEqual({
      left: 515, top: 80, minWidth: 342, maxWidth: 342, maxHeight: 44, line: { width: 342, height: 44 },
    });
    expect(choiceLineFor(trigger(true, false))).toBeNull();
  });

  it('leaves every other pulldown as a list', () => {
    stubDom(['foldable', 'fold-book']);
    expect(choiceLineFor(trigger(false))).toBeNull();
    stubDom(['foldable', 'wide']);
    expect(choiceLineFor(trigger(true))).toBeNull();
    stubDom([]);
    expect(choiceLineFor(trigger(true))).toBeNull();
  });
});
