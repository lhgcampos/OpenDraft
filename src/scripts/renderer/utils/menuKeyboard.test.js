import { format as formatTestName } from 'node:util';
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { menuKeyShortcuts, menuSearchKey, menuSearchText } from './menuKeyboard.js';

describe('menu typeahead text', () => {
  it('keeps Indic vowel signs, viramas and joiners distinct', () => {
    for (const [base, marked] of [['क', 'कि'], ['ক', 'কি'], ['ક', 'કિ'], ['க', 'கி'], ['క', 'కి'], ['ക', 'കി'], ['ಕ', 'ಕಿ'], ['ਕ', 'ਕਿ'], ['କ', 'କି']]) {
      expect(menuSearchText(base)).not.toBe(menuSearchText(marked));
      expect(menuSearchText(marked).startsWith(menuSearchText(base))).toBe(true);
    }
    expect(menuSearchText('क्ष')).toBe('क्ष');
    expect(menuSearchText('क्‍ष')).toBe('क्‍ष');
    expect(menuSearchText('ि')).not.toBe('');
  });

  it('still folds Latin accents and canonical equivalents', () => {
    expect(menuSearchText('ÉDITION')).toBe('edition');
    expect(menuSearchText('E\u0301dition')).toBe('edition');
    expect(menuSearchText('Zażółć')).toBe('zazołc');
    expect(menuSearchText('éकि')).toBe('eकि');
  });

  for (const row of ['क', 'ि', 'कि', 'क्ष', '😀', 'é', 'E\u0301']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('accepts the printable key %s', ...values), () => (key => {
    expect(menuSearchKey(key)).toBe(true);
  })(...values));
};

  for (const row of ['', ' ', '\n', '\u0000', 'Shift', 'Dead', 'ArrowRight', 'F10', 'ab']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('ignores the non-character key %s', ...values), () => (key => {
    expect(menuSearchKey(key)).toBe(false);
  })(...values));
};
});

describe('announced menu shortcuts', () => {
  for (const row of [
    ['⌘S', 'Meta+S'], ['⇧⌘S', 'Shift+Meta+S'], ['⌃⌥⇧⌘A', 'Control+Alt+Shift+Meta+A'],
    ['Ctrl+S', 'Control+S'], ['⇧Ctrl+S', 'Shift+Control+S'], ['Ctrl+⇧A', 'Control+Shift+A'],
    ['Ctrl++', 'Control+plus'], ['Ctrl+−', 'Control+-'], ['⌥↩', 'Alt+Enter'],
    ['Ctrl+Alt+Enter', 'Control+Alt+Enter'], ['F7', 'F7'], ['⇧F7', 'Shift+F7'],
    ['Ctrl+Down', 'Control+ArrowDown'], ['Alt+Space', 'Alt+Space'],
  ]) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('converts %s to %s', ...values), () => ((display, aria) => {
    expect(menuKeyShortcuts(display)).toBe(aria);
  })(...values));
};

  for (const row of [undefined, '', 'not a shortcut', 'Ctrl+', 'Ctrl+K Ctrl+C']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('omits unsupported notation %s', ...values), () => (display => {
    expect(menuKeyShortcuts(display)).toBeUndefined();
  })(...values));
};
});
