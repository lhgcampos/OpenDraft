import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { NativeEngine } from './nativeEngine.js';

afterEach(() => { delete window.openDraft; });

test('loads installed voices through the named speech bridge', async () => {
  window.openDraft = {
    listSystemVoices: async () => [
      { id: 'Alice', name: 'Alice', lang: 'en-GB', gender: 'female', detail: 'System' },
      { id: 'Fred', name: 'Fred', lang: 'en-US' },
    ],
  };
  const voices = await new NativeEngine().listVoices();
  assert.deepEqual(voices.map(({ id, name, lang }) => ({ id, name, lang })), [
    { id: 'Alice', name: 'Alice', lang: 'en-GB' },
    { id: 'Fred', name: 'Fred', lang: 'en-US' },
  ]);
  assert.equal(voices[0].gender, 'female');
  assert.equal(voices[0].detail, 'System');
});

test('sends native speech, handles word marks and ignores earlier utterances', async t => {
  let events = [];
  const speak = t.mock.fn(async ({ id }) => {
    events = [
      { id: id - 1, kind: 'error', message: 'Previous line' },
      { id, kind: 'start' },
      { id, kind: 'word', start: 0, end: 4 },
      { id, kind: 'done' },
    ];
  });
  window.openDraft = { speak, pollSpeech: async () => events.splice(0) };
  const onWord = t.mock.fn();
  const onStart = t.mock.fn();
  await new NativeEngine().speak('FADE IN:', {
    signal: new AbortController().signal, voiceId: 'Alice', rate: 1, pitch: 1, onWord, onStart,
  });
  const request = speak.mock.calls[0].arguments[0];
  assert.equal(request.text, 'FADE IN:');
  assert.equal(request.voice, 'Alice');
  assert.ok(Number.isInteger(request.id));
  assert.equal(onStart.mock.callCount(), 1);
  assert.deepEqual(onWord.mock.calls[0].arguments, [0, 4]);
});

test('aborting an in-flight utterance stops the native engine', async t => {
  const abort = new AbortController();
  const stopSpeech = t.mock.fn(async () => {});
  window.openDraft = {
    speak: async () => { abort.abort(); },
    pollSpeech: async () => [],
    stopSpeech,
  };
  await new NativeEngine().speak('A line', { signal: abort.signal, rate: 1 });
  assert.equal(stopSpeech.mock.callCount(), 1);
});
