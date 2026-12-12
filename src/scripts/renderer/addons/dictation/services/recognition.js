import { permissionErrorMessage } from './permissionError.js';
import { t } from '../../../i18n/index.js';


export function browserRecognitionConstructor() {
  const w = window


  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}
export function startBrowserRecognition(
  language,
  callbacks,
) {
  const Constructor = browserRecognitionConstructor();
  if (!Constructor)
    throw new Error(t('addons:dictation.error.browserUnavailable'));
  const recognition = new Constructor();
  let live = true;
  let deadline;
  recognition.lang = language;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    if (!live) return;
    const interim = [];
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) callbacks.result(result[0].transcript);
      else interim.push(result[0].transcript);
    }
    if (interim.length) callbacks.interim(interim.join(' '));
  };
  recognition.onerror = (event) => {
    if (!live) return;
    live = false;
    clearTimeout(deadline);
    callbacks.error(permissionErrorMessage(event.error) ?? t('addons:dictation.error.recognition', { error: event.error }));
    callbacks.end();
    recognition.abort();
  };
  recognition.onend = () => {
    if (live) {
      live = false;
      clearTimeout(deadline);
      callbacks.end();
    }
  };
  try {
    recognition.start();
  } catch (error) {
    live = false;
    try {
      recognition.abort();
    } catch {
      /* Already stopped. */
    }
    const message = permissionErrorMessage(error);
    if (message) throw new Error(message);
    throw error;
  }
  if (live)
    deadline = setTimeout(() => {
      if (!live) return;
      live = false;
      recognition.abort();
      callbacks.end();
    }, 60_000);
  return {
    stop: () => {
      if (live) recognition.stop();
    },
    cancel: () => {
      live = false;
      clearTimeout(deadline);
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    },
  };
}
