/**
 * The interface languages OpenDraft ships, and how one is chosen.
 *
 * This is the language of the APP — menus, dialogs, messages. It has nothing
 * to do with the language a script is written in (see LanguageSelector.tsx,
 * which sets a dialogue line's own `lang`), and it never touches screenplay
 * vocabulary such as INT./EXT., CONT'D or (MORE): those belong to the format
 * and stay as they are in every interface language and in every export.
 *
 * Adding a language: add an entry below, add `locales/<code>/*.json` (one file
 * per namespace in `locales/en`), nothing else. `npm run i18n:check` tells you
 * what is missing.
 */


export const DEFAULT_LANGUAGE = 'en';

/** Picker order: English first, then by English name. */
export const LANGUAGES = [
  { code: 'en', nativeName: 'English', englishName: 'English', dir: 'ltr', intlLocale: 'en' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', dir: 'rtl', intlLocale: 'ar-u-ca-gregory-nu-latn' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', dir: 'ltr', intlLocale: 'fr' },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian', dir: 'rtl', intlLocale: 'fa-u-ca-gregory-nu-latn' },
  // Brazilian Portuguese: the app's Portuguese-speaking users are almost all in Brazil.
  { code: 'pt', nativeName: 'Português (Brasil)', englishName: 'Portuguese (Brazil)', dir: 'ltr', intlLocale: 'pt-BR' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', dir: 'ltr', intlLocale: 'ru' },
  // Neutral Latin-American Spanish: "tú", no "vosotros" — read the same in Madrid and Mexico City.
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', dir: 'ltr', intlLocale: 'es' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', dir: 'ltr', intlLocale: 'tr' },
  // Indian languages. Western digits and the Gregorian calendar everywhere (Bengali and
  // Marathi would otherwise default to their own digits, which would sit beside "Page 12").
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', dir: 'ltr', intlLocale: 'bn-u-ca-gregory-nu-latn' },
  { code: 'gu', nativeName: 'ગુજરાતી', englishName: 'Gujarati', dir: 'ltr', intlLocale: 'gu-u-ca-gregory-nu-latn' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr', intlLocale: 'hi-u-ca-gregory-nu-latn' },
  { code: 'kn', nativeName: 'ಕನ್ನಡ', englishName: 'Kannada', dir: 'ltr', intlLocale: 'kn-u-ca-gregory-nu-latn' },
  { code: 'ml', nativeName: 'മലയാളം', englishName: 'Malayalam', dir: 'ltr', intlLocale: 'ml-u-ca-gregory-nu-latn' },
  { code: 'mr', nativeName: 'मराठी', englishName: 'Marathi', dir: 'ltr', intlLocale: 'mr-u-ca-gregory-nu-latn' },
  { code: 'or', nativeName: 'ଓଡ଼ିଆ', englishName: 'Odia', dir: 'ltr', intlLocale: 'or-u-ca-gregory-nu-latn' },
  { code: 'pa', nativeName: 'ਪੰਜਾਬੀ', englishName: 'Punjabi', dir: 'ltr', intlLocale: 'pa-u-ca-gregory-nu-latn' },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil', dir: 'ltr', intlLocale: 'ta-u-ca-gregory-nu-latn' },
  { code: 'te', nativeName: 'తెలుగు', englishName: 'Telugu', dir: 'ltr', intlLocale: 'te-u-ca-gregory-nu-latn' },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', dir: 'rtl', intlLocale: 'ur-u-ca-gregory-nu-latn' },
];

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);

/** The saved choice: a language, or `system` to follow the device. */


export const LANGUAGE_STORAGE_KEY = 'opendraft:language';

export function isLanguageCode(v) {
  return typeof v === 'string' && (LANGUAGE_CODES ).includes(v);
}

export function isLanguagePreference(v) {
  return v === 'system' || isLanguageCode(v);
}

export function languageInfo(code) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

/**
 * Map a BCP-47 tag from the device ("pt-PT", "fa_AF", "es-419") to a shipped
 * language, or null when there is none. Region and script never matter here:
 * every Portuguese goes to the Brazilian text, every Spanish to the neutral one.
 */
export function matchLanguage(tag) {
  if (!tag || typeof tag !== 'string') return null;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  return isLanguageCode(base) ? base : null;
}

/** The first of the device's preferred languages that OpenDraft ships. */
export function detectDeviceLanguage(
  tags = typeof navigator !== 'undefined'
    ? (navigator.languages?.length ? navigator.languages : [navigator.language])
    : [],
) {
  for (const tag of tags ?? []) {
    const hit = matchLanguage(tag);
    if (hit) return hit;
  }
  return DEFAULT_LANGUAGE;
}

/** Turn the saved preference into the language to actually show. */
export function resolveLanguage(
  pref,
  deviceTags,
) {
  return pref === 'system' ? detectDeviceLanguage(deviceTags) : pref;
}

/** The remembered choice; `system` when none, unreadable or no longer shipped. */
export function readLanguagePreference() {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguagePreference(saved) ? saved : 'system';
  } catch (err) {
    console.warn('[i18n] could not read the saved language', err);
    return 'system';
  }
}

/** Remember the choice. A storage failure is logged; the switch still happens. */
export function saveLanguagePreference(pref) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, pref);
  } catch (err) {
    console.warn('[i18n] could not save the language', err);
  }
}
