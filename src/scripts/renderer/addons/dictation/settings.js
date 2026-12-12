/** Device-only preferences. Never included in scripts or collaboration. */


const KEY = 'opendraft:addon:dictation';
export const DEFAULT_SETTINGS = { engine: 'local', language: 'en', commands: false };
export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      engine: ['local', 'browser', 'device'].includes(saved.engine) ? saved.engine : 'local',
      language: typeof saved.language === 'string' && /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(saved.language) ? saved.language : 'en',
      commands: saved.commands === true,
    };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(settings) { localStorage.setItem(KEY, JSON.stringify(settings)); }
export function forgetSettings() { localStorage.removeItem(KEY); }
