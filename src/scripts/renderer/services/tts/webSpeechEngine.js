import { onlineServicesEnabled } from '../onlinePolicy.js';


import { estimateDurationMs, WordClock } from './wordClock.js';
import { isNoveltyVoice, voiceGender } from './voiceTraits.js';

const VOICE_WAIT_MS = 2500;
const MAX_CHUNK = 220;

export function hasWebSpeech() {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof (window ).SpeechSynthesisUtterance === 'function';
}

/** Installed voices, waiting briefly for the list to load on first use. */
async function loadVoices() {
  if (!hasWebSpeech()) return [];
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length) return now;
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.('voiceschanged', finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener?.('voiceschanged', finish);
    setTimeout(finish, VOICE_WAIT_MS);
  });
}

/** Split into sentence-sized chunks, remembering where each starts. */
export function chunkText(text, max = MAX_CHUNK) {
  const out = [];
  const re = /[^.!?…]+[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g;
  let m;
  let pending = '';
  let pendingStart = 0;
  const flush = () => {
    if (pending.trim()) out.push({ text: pending, offset: pendingStart });
    pending = '';
  };
  while ((m = re.exec(text)) !== null) {
    if (!m[0]) { re.lastIndex++; continue; }
    let sentence = m[0];
    let start = m.index;
    // A single sentence longer than the limit is cut at the last space before it.
    while (sentence.length > max) {
      flush();
      const cut = sentence.lastIndexOf(' ', max) > 0 ? sentence.lastIndexOf(' ', max) + 1 : max;
      out.push({ text: sentence.slice(0, cut), offset: start });
      sentence = sentence.slice(cut);
      start += cut;
    }
    if (pending && pending.length + sentence.length > max) flush();
    if (!pending) pendingStart = start;
    pending += sentence;
  }
  flush();
  return out.length ? out : [{ text, offset: 0 }];
}

export class WebSpeechEngine  {
   kind = 'system' ;
   id = 'web-speech';
   label = 'System voices';
   voices = [];
  /** Held so the browser cannot collect an utterance before its end event. */
   live = null;

  async listVoices() {
    const installed = await loadVoices();
    this.voices = onlineServicesEnabled() ? installed : installed.filter((voice) => voice.localService);
    const seen = new Set();
    const out = [];
    // The platform default first: it is the voice the writer chose for their
    // system, and the natural narrator.
    const ordered = [...this.voices].sort((a, b) => Number(b.default) - Number(a.default));
    for (const v of ordered) {
      const id = v.voiceURI || v.name;
      if (seen.has(id)) continue;
      seen.add(id);
      const novelty = isNoveltyVoice(v.name);
      out.push({
        id,
        name: v.name,
        lang: v.lang || '',
        gender: voiceGender(v.name),
        detail: novelty ? 'novelty' : v.localService === false ? 'online' : undefined,
        novelty,
      });
    }
    return out;
  }

   findVoice(id) {
    if (!id) return null;
    return this.voices.find((v) => (v.voiceURI || v.name) === id)
      ?? this.voices.find((v) => v.name === id)
      ?? null;
  }

  async speak(text, opts) {
    if (!hasWebSpeech()) throw new Error('Speech synthesis is not available in this window.');
    if (!this.voices.length) await this.listVoices();
    const synth = window.speechSynthesis;
    const voice = this.findVoice(opts.voiceId) ?? (!onlineServicesEnabled() ? this.voices[0] : null);
    if (!voice && !onlineServicesEnabled()) throw new Error('No system voices are installed.');
    const chunks = chunkText(text);
    let started = false;

    for (const chunk of chunks) {
      if (opts.signal.aborted) return;
      await new Promise((resolve, reject) => {
        const u = new SpeechSynthesisUtterance(chunk.text);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        }
        u.rate = Math.min(4, Math.max(0.3, opts.rate));
        u.pitch = Math.min(2, Math.max(0, opts.pitch));
        this.live = u;

        // Estimated words until the voice proves it reports its own.
        let realBoundaries = false;
        const clock = new WordClock(chunk.text, (s, e) => opts.onWord?.(chunk.offset + s, chunk.offset + e));
        const expected = estimateDurationMs(chunk.text, u.rate);
        let startedAt = 0;
        let ticker = null;
        let watchdog = null;

        const cleanup = () => {
          if (ticker) clearInterval(ticker);
          if (watchdog) clearTimeout(watchdog);
          opts.signal.removeEventListener('abort', onAbort);
          if (this.live === u) this.live = null;
        };
        const onAbort = () => {
          cleanup();
          synth.cancel();
          resolve();
        };
        opts.signal.addEventListener('abort', onAbort);

        u.onstart = () => {
          startedAt = performance.now();
          if (!started) {
            started = true;
            opts.onStart?.();
          }
          ticker = setInterval(() => {
            if (!realBoundaries) clock.update((performance.now() - startedAt) / expected);
          }, 80);
        };
        u.onboundary = (ev) => {
          if (ev.name && ev.name !== 'word') return;
          realBoundaries = true;
          const start = ev.charIndex ?? 0;
          // Safari leaves charLength undefined; find the end of the word.
          const len = ev.charLength || (/^\S+/.exec(chunk.text.slice(start))?.[0].length ?? 1);
          opts.onWord?.(chunk.offset + start, chunk.offset + start + len);
        };
        u.onend = () => {
          cleanup();
          resolve();
        };
        u.onerror = (ev) => {
          cleanup();
          // cancel() reports itself as an error; that is a stop, not a failure.
          if (opts.signal.aborted || ev.error === 'interrupted' || ev.error === 'canceled') {
            resolve();
            return;
          }
          reject(new Error(`The voice could not speak this line (${ev.error || 'unknown error'}).`));
        };

        // Some engines never fire `end` on a long utterance. Give up waiting
        // well after it should have finished, rather than hang the read.
        watchdog = setTimeout(() => {
          console.warn('[tableRead] web speech never finished an utterance; moving on');
          cleanup();
          synth.cancel();
          resolve();
        }, expected * 3 + 8000);

        try {
          // A paused synthesiser (from another tab, or a stop mid-word in
          // Safari) queues silently forever.
          if (synth.paused) synth.resume();
          synth.speak(u);
        } catch (err) {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    }
  }

  dispose() {
    if (hasWebSpeech()) window.speechSynthesis.cancel();
    this.live = null;
  }
}
