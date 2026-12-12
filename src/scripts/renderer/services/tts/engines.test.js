import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { activeEngineKind, availableEngineKinds, selectedEngineKind } from './engines.js';
import { WebSpeechEngine } from './webSpeechEngine.js';

const unchosen = { aiProvider: '', apiKeys: {}, compatibleBaseUrl: '', enginePreference: 'system', engineChosen: false };
const chose = enginePreference => ({ ...unchosen, enginePreference, engineChosen: true });

function webSpeech(voices = []) {
  window.speechSynthesis = { getVoices: () => voices };
  window.SpeechSynthesisUtterance = function SpeechSynthesisUtterance() {};
}

afterEach(() => {
  delete window.openDraft;
  delete window.speechSynthesis;
  delete window.SpeechSynthesisUtterance;
});

test('desktop permits installed voices even if browser AI was previously chosen', () => {
  window.openDraft = { platform: 'darwin' };
  assert.deepEqual(availableEngineKinds(), ['system']);
  assert.equal(activeEngineKind(unchosen), 'system');
  assert.equal(selectedEngineKind(unchosen), 'system');
  assert.equal(activeEngineKind(chose('ai')), 'system');
});

test('system voice listing excludes remote speech voices in the desktop app', async () => {
  window.openDraft = { platform: 'darwin' };
  webSpeech([
    { name: 'Alice', voiceURI: 'Alice', lang: 'en-GB', localService: true, default: true },
    { name: 'Cloud voice', voiceURI: 'Cloud', lang: 'en-GB', localService: false },
  ]);
  const voices = await new WebSpeechEngine().listVoices();
  assert.deepEqual(voices.map(voice => voice.name), ['Alice']);
});

test('browser voice source follows the explicit selection or configured provider', () => {
  webSpeech();
  assert.deepEqual(availableEngineKinds(), ['system', 'ai']);
  assert.equal(activeEngineKind(unchosen), 'ai');
  assert.equal(selectedEngineKind(unchosen), null);
  assert.equal(activeEngineKind(chose('system')), 'system');
  assert.equal(activeEngineKind(chose('ai')), 'ai');
  const earlier = { ...unchosen, aiProvider: 'openai', apiKeys: { openai: 'test' } };
  assert.equal(selectedEngineKind(earlier), 'ai');
});

test('browser without the Speech API offers AI voices', () => {
  assert.deepEqual(availableEngineKinds(), ['ai']);
  assert.equal(activeEngineKind(chose('system')), 'ai');
});
