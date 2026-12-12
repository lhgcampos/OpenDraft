import { useSyncExternalStore } from 'react';
import {
  getLanguage,
  getLanguagePreference,
  languageInfo,
  setLanguage,
  subscribeLanguage,


} from './index.js';


/** Re-renders when the interface language changes. */
export function useLanguage() {
  const code = useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
  const preference = useSyncExternalStore(subscribeLanguage, getLanguagePreference, getLanguagePreference);
  const info = languageInfo(code);
  return { info, preference, dir: info.dir, isRtl: info.dir === 'rtl', setLanguage };
}
