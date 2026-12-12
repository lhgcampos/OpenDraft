/**
 * OpenDraft's interface translation.
 *
 *   import { useTranslation } from 'react-i18next';   // in components
 *   const { t } = useTranslation('menu');  t('file.save')
 *
 *   import { t } from '../i18n';                      // outside React, at call time
 *   showToast(t('messages:save.failed'))
 *
 * Never call `t()` at module scope: it would run once, in whatever language was
 * active at import, and never follow a language change.
 */
import { getDesktop } from '../desktop/bridge.js';
import i18next from 'i18next';
import { buildSetting } from '../buildEnvironment.js';
import { initReactI18next } from 'react-i18next';
import { desktopBridge } from '../desktop/bridge.js';
import { resources, NAMESPACES } from './resources.js';
import {
  DEFAULT_LANGUAGE,
  languageInfo,
  readLanguagePreference,
  resolveLanguage,
  saveLanguagePreference,


} from './languages.js';

export * from './languages.js';
export { resources, NAMESPACES } from './resources.js';

const warned = new Set();

let preference = 'system';
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.warn('[i18n] a language listener threw', err);
    }
  });
}

/** Put the language and direction on <html> — the browser's own hint for fonts, hyphenation and spell-check. */
export function applyDocumentLanguage(code, root = typeof document !== 'undefined' ? document.documentElement : undefined) {
  if (!root) return;
  const info = languageInfo(code);
  root.setAttribute('lang', info.code);
  root.setAttribute('dir', info.dir);
}

/** Fetch every namespace of a language into i18next. English is already there. */
export async function loadLanguage(code) {
  if (code === DEFAULT_LANGUAGE) return;
  await Promise.all(
    NAMESPACES.map(async (ns) => {
      if (i18next.hasResourceBundle(code, ns)) return;
      try {
        const { default: bundle } = await import(`../locales/${code}/${ns}.json`, { with: { type: 'json' } });
        i18next.addResourceBundle(code, ns, bundle, true, true);
      } catch (err) {
        console.warn(`[i18n] could not load ${code}/${ns}; falling back to English`, err);
      }
    }),
  );
}

/**
 * Start i18next with English and the language the writer chose (or their
 * device uses). Never rejects: a language that cannot be loaded leaves the app
 * in English, which is a working app.
 */
export async function initI18n() {
  preference = readLanguagePreference();
  const wanted = resolveLanguage(preference);

  if (!i18next.isInitialized) {
    await i18next.use(initReactI18next).init({
      resources: { en: resources },
      lng: DEFAULT_LANGUAGE,
      fallbackLng: DEFAULT_LANGUAGE,
      supportedLngs: false,
      ns: NAMESPACES,
      defaultNS: 'common',
      // React escapes what it renders; escaping here as well would show &amp;.
      interpolation: { escapeValue: false },
      // The translations are in memory before the first render, never awaited per use.
      react: { useSuspense: false },
      returnNull: false,
      // One warning per missing key, development only — in production a missing
      // key quietly shows English.
      saveMissing: false,
      parseMissingKeyHandler: (key) => {
        if (buildSetting('DEV') === 'true' && !warned.has(key)) {
          warned.add(key);
          console.warn(`[i18n] missing translation key: ${key}`);
        }
        return key;
      },
    });
  }
  // Plugins register before the app starts, and init() replaces the resource
  // store, so their words are held until now.
  flushPendingPluginResources();

  await switchTo(wanted);
}

/** Apply the interface language to the native macOS menu. */
async function syncNativeMenu(code) {
  try {
    if (desktopBridge()?.platform !== 'darwin') return;
    await getDesktop().setMenuLanguage({ lang: code });
  } catch (err) {
    console.warn('[i18n] could not set the native menu language', err);
  }
}

async function switchTo(code) {
  try {
    await loadLanguage(code);
    await i18next.changeLanguage(code);
    applyDocumentLanguage(code);
    void syncNativeMenu(code);
  } catch (err) {
    console.error(`[i18n] could not switch to "${code}", staying in English`, err);
    try {
      await i18next.changeLanguage(DEFAULT_LANGUAGE);
      applyDocumentLanguage(DEFAULT_LANGUAGE);
    } catch (inner) {
      console.error('[i18n] could not even fall back to English', inner);
    }
  }
  notify();
}

/** Change the interface language (or `system` to follow the device) and remember it. */
export async function setLanguage(pref) {
  preference = pref;
  saveLanguagePreference(pref);
  await switchTo(resolveLanguage(pref));
}

/**
 * Let a plugin or add-on bring its own words. The namespace
 * should be the plugin's id, so it can never collide with the app's own; keys
 * are then reached as `t('my-plugin:menu.export')`. A language the plugin does
 * not provide shows its English.
 *
 *   addPluginResources('my-plugin', { en: { export: 'Export' }, es: { export: 'Exportar' } });
 */


/** Words added before i18next started; init() would otherwise discard them. */
const pendingPluginResources = [];

function flushPendingPluginResources() {
  for (const [namespace, bundles] of pendingPluginResources.splice(0)) addPluginResources(namespace, bundles);
}

export function addPluginResources(
  namespace,
  bundles,
) {
  // Safe to call at import time: a plugin registered before the app starts
  // has its words applied as soon as i18next is ready.
  if (!i18next.isInitialized) {
    pendingPluginResources.push([namespace, bundles]);
    return;
  }
  for (const [code, bundle] of Object.entries(bundles)) {
    if (!bundle) continue;
    try {
      i18next.addResourceBundle(code, namespace, bundle, true, true);
    } catch (err) {
      console.warn(`[i18n] could not add "${namespace}" for ${code}`, err);
    }
  }
}

/** What the writer chose — `system` or a language. */
export function getLanguagePreference() {
  return preference;
}

/** The language on screen right now. */
export function getLanguage() {
  return languageInfo(i18next.language || DEFAULT_LANGUAGE).code;
}

export function subscribeLanguage(fn) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** `t` for code that is not a component. Call it when the text is needed, not at import. */
export const t = i18next.t.bind(i18next);

export { i18next };
