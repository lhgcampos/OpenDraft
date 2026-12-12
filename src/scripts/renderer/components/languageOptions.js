import {
  LANGUAGES,
  detectDeviceLanguage,
  languageInfo,


} from '../i18n/languages.js';


/**
 * The entries of Settings -> Language: first "follow the device", then every
 * shipped language under its own name (an autonym is never translated, so a
 * writer who cannot read the current language can still find theirs).
 *
 * `systemLabel` turns the device language's own name into the first entry's
 * text (it comes from the translations, so this stays free of them).
 */
export function buildLanguageOptions(
  systemLabel,
  deviceTags,
) {
  let deviceName = languageInfo('en').nativeName;
  try {
    deviceName = languageInfo(detectDeviceLanguage(deviceTags)).nativeName;
  } catch (err) {
    console.warn('[settings] could not detect the device language', err);
  }
  return [
    { value: 'system', label: systemLabel(deviceName) },
    ...[...LANGUAGES]
      .sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.englishName.localeCompare(b.englishName, 'en')))
      .map((l) => ({ value: l.code, label: l.nativeName, lang: l.code, dir: l.dir })),
  ];
}
