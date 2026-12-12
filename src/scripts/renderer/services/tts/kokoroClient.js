import { bundledAssetUrl } from '../../buildEnvironment.js';


import { t } from '../../i18n/index.js';


/** A line taking longer than this is treated as stuck. */
const GENERATE_TIMEOUT_MS = 120_000;

let worker = null;
let ready = null;
let nextId = 1;
const pending = new Map();
const fileProgress = new Map();
const listeners = new Set();
let progress = { fraction: null, device: null, busy: 0 };

function publish(patch) {
  const p = { ...progress, ...patch };
  progress = p;
  for (const fn of listeners) fn(p);
}

/** Follow the model download; returns an unsubscribe function. */
export function onKokoroProgress(fn) {
  listeners.add(fn);
  fn(progress);
  return () => { listeners.delete(fn); };
}

/** Voice grades from the model card; better voices are offered first. */
const GRADE_ORDER = ['A', 'A-', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F+', 'F'];

function toVoiceInfo(v) {
  const accent = v.language === 'en-gb' ? 'British' : v.language === 'en-us' ? 'American' : v.language;
  const g = v.gender.toLowerCase();
  return {
    id: `kokoro:${v.id}`,
    name: v.name,
    lang: v.language,
    gender: g === 'female' || g === 'male' ? g : undefined,
    detail: [accent, v.grade ? `grade ${v.grade}` : ''].filter(Boolean).join(', '),
  };
}

function spawn() {
  if (worker) return worker;
  const w = new Worker(bundledAssetUrl('assets/kokoro-worker.js'), { type: 'module' });
  w.onmessage = (ev) => {
    const msg = ev.data


    if (msg.type === 'progress' && msg.file) {
      fileProgress.set(msg.file, { loaded: msg.loaded ?? 0, total: msg.total ?? 0 });
      let loaded = 0;
      let total = 0;
      for (const f of fileProgress.values()) { loaded += f.loaded; total += f.total; }
      publish({ fraction: total > 0 ? Math.min(1, loaded / total) : null });
    } else if (msg.type === 'audio' && msg.id !== undefined && msg.wav) {
      pending.get(msg.id)?.resolve(msg.wav);
      pending.delete(msg.id);
    } else if (msg.type === 'error' && msg.id !== undefined) {
      pending.get(msg.id)?.reject(new Error(msg.message || 'Kokoro failed.'));
      pending.delete(msg.id);
    }
  };
  w.onerror = (ev) => {
    console.error('[kokoro] worker crashed:', ev.message);
    const err = new Error(t('messages:tts.kokoroStopped', { message: ev.message || t('messages:tts.kokoroUnknown') }));
    for (const p of pending.values()) p.reject(err);
    pending.clear();
    worker?.terminate();
    worker = null;
    ready = null;
    publish({ fraction: null, device: null, busy: 0 });
  };
  worker = w;
  return w;
}

/** Load the model (downloading it the first time) and list its voices. */
export function kokoroVoices() {
  if (!ready) {
    ready = new Promise((resolve, reject) => {
      const w = spawn();
      const onMessage = (ev) => {
        const msg = ev.data ;
        if (msg.type === 'ready') {
          w.removeEventListener('message', onMessage);
          console.info(`[kokoro] model ready on ${msg.device === 'webgpu' ? 'the GPU (WebGPU)' : 'the CPU (WebAssembly)'}`);
          publish({ fraction: null, device: msg.device ?? null });
          const voices = (msg.voices || [])
            .sort((a, b) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade) || a.name.localeCompare(b.name))
            .map(toVoiceInfo);
          resolve(voices);
        } else if (msg.type === 'error' && msg.id === undefined) {
          w.removeEventListener('message', onMessage);
          publish({ fraction: null });
          reject(new Error(msg.message || 'The Kokoro voice model could not be loaded.'));
        }
      };
      w.addEventListener('message', onMessage);
      w.postMessage({ type: 'load' });
    });
    ready.catch(() => { ready = null; });
  }
  return ready;
}

/** Speak `text` in Kokoro voice `voice` (bare id, e.g. 'af_heart'); resolves to WAV bytes. */
export async function kokoroGenerate(text, voice) {
  await kokoroVoices();
  const w = spawn();
  const id = nextId++;
  publish({ busy: progress.busy + 1 });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(
          `Kokoro took more than ${GENERATE_TIMEOUT_MS / 60000} minutes to speak one line on this device's `
          + `${progress.device === 'webgpu' ? 'graphics chip' : 'processor'}. Try installed or another AI voice.`,
        ));
      }, GENERATE_TIMEOUT_MS);
      pending.set(id, {
        resolve: (wav) => { clearTimeout(timer); resolve(wav); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      // Speed is applied at playback, like every other AI voice, so a speed
      // change never regenerates audio.
      w.postMessage({ type: 'generate', id, text, voice, speed: 1 });
    });
  } finally {
    publish({ busy: Math.max(0, progress.busy - 1) });
  }
}
