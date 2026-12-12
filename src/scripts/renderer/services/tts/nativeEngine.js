/** System speech through the Electron host. Speech starts asynchronously and
 * the renderer polls the word position so Stop can interrupt long lines. */
import { getDesktop, } from '../../desktop/bridge.js';

import { estimateDurationMs, WordClock } from './wordClock.js';
import { isNoveltyVoice, voiceGender } from './voiceTraits.js';
import { t } from '../../i18n/index.js';

const POLL_MS = 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let nextUtteranceId = 1;

export class NativeEngine  {
   kind = 'system' ;
   id = 'native';
   label = 'System voices';

  async listVoices() {
    const voices = await getDesktop().listSystemVoices();
    return voices.map((voice) => {
      const novelty = isNoveltyVoice(voice.name);
      return {
        id: voice.id,
        name: voice.name,
        lang: voice.lang || '',
        gender: voice.gender === 'female' || voice.gender === 'male' ? voice.gender : voiceGender(voice.name),
        detail: novelty ? 'novelty' : voice.detail || undefined,
        novelty,
      };
    });
  }

  async speak(text, opts) {
    if (opts.signal.aborted) return;
    const id = nextUtteranceId++;
    // Drop anything left over from an earlier utterance.
    await getDesktop().pollSpeech().catch(() => []);
    await getDesktop().speak({
      id,
      text,
      voice: opts.voiceId ?? undefined,
      rate: opts.rate,
      pitch: opts.pitch,
    });

    const clock = new WordClock(text, opts.onWord);
    const expected = estimateDurationMs(text, opts.rate);
    let startedAt = 0;
    let realWords = false;
    const giveUpAt = Date.now() + expected * 3 + 15000;

    for (;;) {
      if (opts.signal.aborted) {
        await getDesktop().stopSpeech().catch((err) => console.warn('[tableRead] native stop failed:', err));
        return;
      }
      let events = [];
      try {
        events = await getDesktop().pollSpeech();
      } catch (err) {
        throw new Error(t('messages:tts.systemStopped', { message: err instanceof Error ? err.message : String(err) }));
      }
      for (const ev of events) {
        if (ev.id !== id) continue;
        if (ev.kind === 'start' && !startedAt) {
          startedAt = performance.now();
          opts.onStart?.();
        } else if (ev.kind === 'word' && typeof ev.start === 'number' && typeof ev.end === 'number') {
          realWords = true;
          opts.onWord?.(ev.start, ev.end);
        } else if (ev.kind === 'done') {
          return;
        } else if (ev.kind === 'error') {
          throw new Error(ev.message || 'The system voice could not speak this line.');
        }
      }
      if (startedAt && !realWords) clock.update((performance.now() - startedAt) / expected);
      if (Date.now() > giveUpAt) {
        console.warn('[tableRead] native speech never reported finishing; moving on');
        await getDesktop().stopSpeech().catch(() => undefined);
        return;
      }
      await sleep(POLL_MS);
    }
  }

  dispose() {
    void getDesktop().stopSpeech().catch(() => undefined);
  }
}
