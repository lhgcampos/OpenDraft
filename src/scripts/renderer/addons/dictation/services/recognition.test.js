import { setBrowserGlobal, restoreBrowserGlobals } from '../../../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { afterEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { startBrowserRecognition, } from "./recognition.js";
const start = spies.fn(),
  stop = spies.fn(),
  abort = spies.fn();
class Recognition {
  static instance;
  lang = '';
  continuous = true;
  interimResults = false;
  onresult = null;
  onerror = null;
  onend = null;
  start = start;
  stop = stop;
  abort = abort;
  constructor() {
    Recognition.instance = this;
  }
}
const callbacks = () => ({ result: spies.fn(), interim: spies.fn(), error: spies.fn(), end: spies.fn() });
afterEach(() => {
  Recognition.instance?.onend?.();
  restoreBrowserGlobals();
  spies.clearAllMocks();
});
describe('browser dictation lifecycle', () => {
  it('reports unsupported browsers without trying to record', () => {
    setBrowserGlobal('window', {});
    expect(() => startBrowserRecognition('en', callbacks())).toThrow(/Local Whisper/);
  });
  it('requests the selected language and separates interim from final text', () => {
    setBrowserGlobal('window', { SpeechRecognition: Recognition });
    const cb = callbacks();
    startBrowserRecognition('pl', cb);
    expect(Recognition.instance.lang).toBe('pl');
    expect(Recognition.instance.continuous).toBe(false);
    Recognition.instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'pending' } }],
    });
    expect(cb.result).not.toHaveBeenCalled();
    expect(cb.interim).toHaveBeenCalledWith('pending');
    Recognition.instance.onresult({
      resultIndex: 1,
      results: [
        { isFinal: true, 0: { transcript: 'old' } },
        { isFinal: true, 0: { transcript: 'final' } },
      ],
    });
    expect(cb.result.mock.calls).toEqual([['final']]);
    expect(cb.interim).toHaveBeenCalledTimes(1);
  });
  it('ignores callbacks that arrive after cancellation', () => {
    setBrowserGlobal('window', { webkitSpeechRecognition: Recognition });
    const cb = callbacks();
    const session = startBrowserRecognition('en', cb);
    const late = Recognition.instance.onresult;
    session.cancel();
    late({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'late' } }] });
    expect(cb.result).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledTimes(1);
  });
  it('ends and aborts on permission failure even without an end event', () => {
    setBrowserGlobal('window', { SpeechRecognition: Recognition });
    const cb = callbacks();
    startBrowserRecognition('en', cb);
    Recognition.instance.onerror({ error: 'not-allowed' });
    Recognition.instance.onend();
    Recognition.instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'late' } }],
    });
    expect(cb.error).toHaveBeenCalledWith(
      expect.stringMatching(/Allow microphone access.*browser settings/),
    );
    expect(cb.end).toHaveBeenCalledTimes(1);
    expect(abort).toHaveBeenCalledTimes(1);
    expect(cb.result).not.toHaveBeenCalled();
  });
  it('allows final results after Stop, until the recognizer ends', () => {
    setBrowserGlobal('window', { SpeechRecognition: Recognition });
    const cb = callbacks();
    const session = startBrowserRecognition('en', cb);
    session.stop();
    Recognition.instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'last phrase' } }],
    });
    Recognition.instance.onend();
    expect(cb.result).toHaveBeenCalledWith('last phrase');
    expect(cb.end).toHaveBeenCalledTimes(1);
  });
});

it('explains a denied speech service and ignores late results', () => {
  setBrowserGlobal('window', { SpeechRecognition: Recognition });
  const cb = callbacks();
  startBrowserRecognition('en', cb);
  Recognition.instance.onerror({ error: 'service-not-allowed' });
  Recognition.instance.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: 'late' } }],
  });
  expect(cb.error).toHaveBeenCalledWith(expect.stringMatching(/browser settings/));
  expect(cb.result).not.toHaveBeenCalled();
  expect(cb.end).toHaveBeenCalledTimes(1);
});

it('explains a synchronous permission refusal from Start', () => {
  setBrowserGlobal('window', { SpeechRecognition: Recognition });
  start.mockImplementationOnce(() => {
    throw new DOMException('blocked', 'NotAllowedError');
  });
  expect(() => startBrowserRecognition('en', callbacks())).toThrow(
    /Allow microphone access.*browser settings/,
  );
  expect(abort).toHaveBeenCalledTimes(1);
});
