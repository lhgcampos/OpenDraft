import { setBrowserGlobal, restoreBrowserGlobals } from '../../../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { eventually } from '../../../test/eventually.js';
import { afterEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';
import { startLocalRecognition, disposeLocalRecognition } from "./local.js";
const callbacks = () => ({ result: spies.fn(), interim: spies.fn(), error: spies.fn(), end: spies.fn() });
afterEach(() => {
  disposeLocalRecognition();
  restoreBrowserGlobals();
  mock.timers.reset();
});
describe('local recording resource ownership', () => {
  it('releases a microphone granted after Cancel', async () => {
    let grant;
    const stop = spies.fn();
    setBrowserGlobal('navigator', {
      mediaDevices: {
        getUserMedia: () =>
          new Promise((r) => {
            grant = r;
          }),
      },
    });
    setBrowserGlobal('MediaRecorder', class {});
    const abort = new AbortController();
    const pending = startLocalRecognition('en', callbacks(), abort.signal);
    abort.abort();
    grant({ getTracks: () => [{ stop }] });
    await expect(pending).rejects.toThrow(/Cancelled/);
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('releases the microphone if MediaRecorder cannot initialize', async () => {
    const stop = spies.fn();
    setBrowserGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    setBrowserGlobal(
      'MediaRecorder',
      class {
        constructor() {
          throw new Error('No audio codec');
        }
      },
    );
    await expect(
      startLocalRecognition('en', callbacks(), new AbortController().signal),
    ).rejects.toThrow('No audio codec');
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('cancels without launching an inference worker or delivering text', async () => {
    const stop = spies.fn();
    const worker = spies.fn();
    setBrowserGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    setBrowserGlobal('Worker', worker);
    setBrowserGlobal(
      'MediaRecorder',
      class {
        state = 'inactive';
        onstop = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      },
    );
    const abort = new AbortController();
    const cb = callbacks();
    await startLocalRecognition('en', cb, abort.signal);
    abort.abort();
    expect(stop).toHaveBeenCalled();
    expect(worker).not.toHaveBeenCalled();
    expect(cb.result).not.toHaveBeenCalled();
  });
  it('releases the microphone before decoding and reports decoding failure', async () => {
    const stop = spies.fn();
    const close = spies.fn().mockResolvedValue(undefined);
    setBrowserGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    setBrowserGlobal(
      'MediaRecorder',
      class {
        state = 'inactive';
        mimeType = 'audio/webm';
        onstop = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      },
    );
    setBrowserGlobal(
      'AudioContext',
      class {
        close = close;
        decodeAudioData = async () => {
          expect(stop).toHaveBeenCalled();
          throw new Error('Invalid audio');
        };
      },
    );
    const cb = callbacks();
    const session = await startLocalRecognition('en', cb, new AbortController().signal);
    session.stop();
    await eventually(() => expect(cb.error).toHaveBeenCalledWith('Invalid audio'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(cb.end).toHaveBeenCalledTimes(1);
  });
});

function localEnvironment() {
  const stopTrack = spies.fn();
  setBrowserGlobal('navigator', {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  });
  setBrowserGlobal(
    'MediaRecorder',
    class {
      state = 'inactive';
      mimeType = 'audio/webm';
      onstop = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    },
  );
  setBrowserGlobal(
    'AudioContext',
    class {
      close = spies.fn().mockResolvedValue(undefined);
      decodeAudioData = async () => ({
        length: 2,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(2),
      });
    },
  );
  const workers


 = [];
  setBrowserGlobal(
    'Worker',
    class {
      onmessage = null;
      onerror = null;
      terminate = spies.fn();
      postMessage = spies.fn();
      constructor() {
        workers.push(this);
      }
    },
  );
  return workers;
}

it('reuses the loaded worker for successive phrases and releases it on close', async () => {
  const workers = localEnvironment();
  for (const phrase of ['first phrase', 'second phrase']) {
    const cb = callbacks();
    const abort = new AbortController();
    const session = await startLocalRecognition('en', cb, abort.signal);
    session.stop();
    await eventually(() => expect(workers[0]?.postMessage).toHaveBeenCalled());
    const worker = workers[0];
    const id = worker.postMessage.mock.lastCall[0].id;
    worker.onmessage({ data: { id: 'stale', kind: 'result', text: 'wrong phrase' } });
    expect(cb.result).not.toHaveBeenCalled();
    worker.onmessage({ data: { id, kind: 'result', text: phrase } });
    expect(cb.result.mock.calls).toEqual([[phrase]]);
    expect(cb.end).toHaveBeenCalledTimes(1);
    abort.abort();
    session.cancel();
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.postMessage.mockClear();
  }
  expect(workers).toHaveLength(1);
  disposeLocalRecognition();
  expect(workers[0].terminate).toHaveBeenCalledTimes(1);
});

it('terminates cancelled inference and ignores the old worker result', async () => {
  const workers = localEnvironment();
  const cb = callbacks();
  const abort = new AbortController();
  const session = await startLocalRecognition('en', cb, abort.signal);
  session.stop();
  await eventually(() => expect(workers[0]?.postMessage).toHaveBeenCalled());
  const oldHandler = workers[0].onmessage;
  const id = workers[0].postMessage.mock.lastCall[0].id;
  abort.abort();
  expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  oldHandler({ data: { id, kind: 'result', text: 'too late' } });
  expect(cb.result).not.toHaveBeenCalled();
});

it('explains a denied microphone before any recorder or worker is created', async () => {
  const recorder = spies.fn();
  setBrowserGlobal('navigator', {
    mediaDevices: {
      getUserMedia: spies.fn()
        .mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError')),
    },
  });
  setBrowserGlobal('MediaRecorder', recorder);
  await expect(
    startLocalRecognition('en', callbacks(), new AbortController().signal),
  ).rejects.toThrow(/Allow microphone access.*browser settings/);
  expect(recorder).not.toHaveBeenCalled();
});

it('handles an AudioContext close rejection without losing the recognition failure', async () => {
  const warn = spies.spyOn(console, 'warn').mockImplementation(() => {});
  localEnvironment();
  const close = spies.fn().mockRejectedValue(new Error('close rejected'));
  setBrowserGlobal(
    'AudioContext',
    class {
      close = close;
      decodeAudioData = async () => {
        throw new Error('decode rejected');
      };
    },
  );
  try {
    const cb = callbacks();
    const session = await startLocalRecognition('en', cb, new AbortController().signal);
    session.stop();
    await eventually(() =>
      expect(warn).toHaveBeenCalledWith(
        '[dictation] could not close the audio context',
        expect.any(Error),
      ),
    );
    expect(cb.error.mock.calls).toEqual([['decode rejected']]);
    expect(cb.end).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});
