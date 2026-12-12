/**
 * The assistant's settings, kept on this device only.
 *
 * Never written into scripts, never synced: the server address, the model name
 * and an API key, if the server needs one. `forgetSettings` is what the writer
 * gets when they turn the add-on off and ask for its settings to be deleted.
 */
import { t } from '../../i18n/index.js';

import { DEFAULT_OLLAMA_URL, DEFAULT_OPENAI_URL } from './client.js';

const STORAGE_KEY = 'opendraft:addon:ai-assistant';


export const DEFAULT_SETTINGS = {
  provider: 'ollama',
  baseUrl: DEFAULT_OLLAMA_URL,
  model: 'qwen2.5',
  apiKey: '',
};

/** The address an OpenAI-compatible local server usually listens on. */
export const DEFAULT_COMPATIBLE_URL = DEFAULT_OPENAI_URL;

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const saved = JSON.parse(raw) ;
    return {
      provider: saved.provider === 'openai' ? 'openai' : 'ollama',
      baseUrl: typeof saved.baseUrl === 'string' && saved.baseUrl.trim()
        ? saved.baseUrl.trim()
        : DEFAULT_SETTINGS.baseUrl,
      model: typeof saved.model === 'string' && saved.model.trim()
        ? saved.model.trim()
        : DEFAULT_SETTINGS.model,
      apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
    };
  } catch (err) {
    console.warn('[ai-assistant] could not read settings; using defaults', err);
    return { ...DEFAULT_SETTINGS };
  }
}

/** Throws with a message the settings form can show. */
export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    throw new Error(
      t('addons:assistant.settings.saveFailed', { message: err instanceof Error ? err.message : String(err) }),
    );
  }
}

/** Called when the writer turns the add-on off and asks for its settings to be deleted. */
export function forgetSettings() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.warn('[ai-assistant] could not delete settings', err);
  }
}
