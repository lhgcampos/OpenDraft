import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { NativeEngine } from './nativeEngine.js';
import * as player from './player.js';
import { useTableReadStore } from '../../stores/tableReadStore.js';
import { useVoiceSettingsStore } from '../../stores/voiceSettingsStore.js';

const schema = new Schema({ nodes: {
  doc: { content: 'action+' }, action: { content: 'text*' }, text: {},
} });
const original = ['First line.', 'Second line.', 'Third line.'];
const paragraph = text => schema.nodes.action.create(null, schema.text(text));

async function editorFixture(t) {
  window.openDraft = {
    platform: 'darwin',
    listSystemVoices: async () => [{ id: 'reader', name: 'Reader', lang: 'en-US' }],
    stopSpeech: async () => {},
  };
  t.after(() => {
    player.teardown();
    player.resetEngine();
    delete window.openDraft;
  });
  const voiceSettings = useVoiceSettingsStore.getState();
  useVoiceSettingsStore.setState({ options: { ...voiceSettings.options, followScript: false } });
  const spoken = t.mock.method(NativeEngine.prototype, 'speak', (_text, { signal }) =>
    new Promise(resolve => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', resolve, { once: true });
    }));
  let state = EditorState.create({ schema, doc: schema.nodes.doc.create(null, original.map(paragraph)) });
  let listener;
  function dispatch(transaction) {
    state = state.apply(transaction);
    listener?.({ transaction });
  }
  const editor = {
    get state() { return state; },
    isDestroyed: false,
    on(_name, callback) { listener = callback; },
    off() { listener = undefined; },
    view: { dispatch },
  };
  player.prepare(editor);
  await tick();
  return {
    editor,
    spoken,
    prepend(text) {
      dispatch(state.tr.insert(0, paragraph(text)).setMeta('y-sync$', { isChangeOrigin: true }));
    },
    removeAll() { dispatch(state.tr.delete(0, state.doc.content.size)); },
  };
}

async function expectSpeech(spoken, count, text) {
  for (let attempt = 0; attempt < 100 && spoken.mock.callCount() < count; attempt++) await tick();
  assert.equal(spoken.mock.callCount(), count);
  assert.equal(spoken.mock.calls[count - 1].arguments[0], text);
}

for (const { label, index, target, navigate } of [
  { label: 'Next', index: 0, target: 1, navigate: () => player.step(1) },
  { label: 'Previous', index: 2, target: 1, navigate: () => player.step(-1) },
  { label: 'direct selection', index: 0, target: 2, navigate: () => player.jumpTo(2) },
]) {
  test(`Table Read preserves ${label} after a line is inserted before the current text`, async t => {
    const { editor, spoken, prepend } = await editorFixture(t);
    player.play(editor, index);
    await expectSpeech(spoken, 1, original[index]);
    prepend('Inserted before.');
    navigate();
    await expectSpeech(spoken, 2, original[target]);
    assert.equal(useTableReadStore.getState().current, target + 1);
  });
}

test('previewing a line, pausing and resuming keeps the selected line through edits', async t => {
  const { editor, spoken, prepend } = await editorFixture(t);
  player.play(editor, 0);
  await expectSpeech(spoken, 1, original[0]);
  player.pause();
  prepend('Inserted before.');
  player.jumpTo(2);
  assert.equal(useTableReadStore.getState().status, 'paused');
  assert.equal(useTableReadStore.getState().current, 3);
  player.resume();
  await expectSpeech(spoken, 2, original[2]);
});

test('Table Read stops if all speakable content has been removed', async t => {
  const { editor, spoken, removeAll } = await editorFixture(t);
  player.play(editor, 0);
  await expectSpeech(spoken, 1, original[0]);
  removeAll();
  player.jumpTo(2);
  await tick();
  assert.equal(useTableReadStore.getState().status, 'idle');
  assert.equal(useTableReadStore.getState().lines.length, 0);
  assert.equal(spoken.mock.callCount(), 1);
});
