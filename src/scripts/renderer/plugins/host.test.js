import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
/**
 * The host services plugins import as `@core/plugins/host`: what they promise
 * a plugin, independent of how fileOps and Paste as Fountain do the work.
 */
import { beforeEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';


const fake = (() => ({
  opened: null ,
  filters: [] ,
  inserted: [] ,
  openError: null ,
}))();

const actual1 = await import("../utils/fileOps.js");
const replacement1 = await (() => ({
  openFileBytes: async (filters) => {
    fake.filters.push(filters);
    if (fake.openError) throw fake.openError;
    return fake.opened;
  },
}))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("../utils/fileOps.js", { defaultExport: default1, namedExports: named1 });
const actual2 = await import("../utils/pasteFountain.js");
const replacement2 = await (() => ({
  insertFountainText: (editor, text) => {
    fake.inserted.push({ editor, text });
    if (text.trim() === '') return 'empty';
    return text === 'REFUSED' ? 'refused' : 'inserted';
  },
}))(async () => actual2);
const { default: default2, ...named2 } = { ...actual2, ...replacement2 };
mock.module("../utils/pasteFountain.js", { defaultExport: default2, namedExports: named2 });
const { insertFountain, pickFile } = await import("./host.js");
const { pluginRegistry } = await import("./registry.js");


const editor = (over = {}) =>
  ({ isDestroyed: false, isEditable: true, ...over }) ;

beforeEach(() => {
  fake.opened = null;
  fake.filters = [];
  fake.inserted = [];
  fake.openError = null;
  spies.restoreAllMocks();
});

describe('pickFile', () => {
  it('returns the name and bytes of the chosen file', async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    fake.opened = { name: 'notes.png', content: bytes };
    await expect(pickFile([{ name: 'Images', extensions: ['png'] }])).resolves.toEqual({
      name: 'notes.png',
      bytes,
    });
  });

  it('resolves to null when the writer cancels', async () => {
    await expect(pickFile()).resolves.toBeNull();
  });

  it('normalises extensions: no dot, lower case, blanks dropped', async () => {
    await pickFile([
      { name: 'Audio', extensions: ['.MP3', 'wav', '', '*.ogg', ' m4a '] },
      { name: 'Nothing', extensions: ['', '.', '*.'] },
    ]);
    expect(fake.filters[0]).toEqual([{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }]);
  });

  it('passes no filters rather than an empty list, which would hide every file', async () => {
    await pickFile([{ name: 'Nothing', extensions: [] }]);
    await pickFile();
    expect(fake.filters).toEqual([undefined, undefined]);
  });

  it('rejects with the reason when the file cannot be read', async () => {
    fake.openError = new Error('Failed to read /x.wav: denied');
    await expect(pickFile()).rejects.toThrow('denied');
  });
});

describe('insertFountain', () => {
  it('inserts into the editor it is given', () => {
    const target = editor();
    expect(insertFountain('INT. ROOM - DAY', target)).toBe(true);
    expect(fake.inserted).toEqual([{ editor: target, text: 'INT. ROOM - DAY' }]);
  });

  it('defaults to the script open now', () => {
    const open = editor();
    spies.spyOn(pluginRegistry, 'getEditor').mockReturnValue(open);
    expect(insertFountain('Hello')).toBe(true);
    expect(fake.inserted[0].editor).toBe(open);
  });

  it('changes nothing when no script is open', () => {
    spies.spyOn(pluginRegistry, 'getEditor').mockReturnValue(null);
    expect(insertFountain('Hello')).toBe(false);
    expect(fake.inserted).toEqual([]);
  });

  it('never writes into a read-only or destroyed editor', () => {
    expect(insertFountain('Hello', editor({ isEditable: false }))).toBe(false);
    expect(insertFountain('Hello', editor({ isDestroyed: true }))).toBe(false);
    expect(fake.inserted).toEqual([]);
  });

  it('reports false when there is nothing to insert', () => {
    expect(insertFountain('   ', editor())).toBe(false);
  });

  it('reports false when the editor refuses the insert', () => {
    expect(insertFountain('REFUSED', editor())).toBe(false);
  });
});
