import { getOS, hidesOtherMobilePlatforms, isNativeApp } from '../../services/platform.js';
import { browserRecognitionConstructor } from './services/recognition.js';

import { t } from '../../i18n/index.js';
/** The engine's name for the writer. Resolved at call time so it follows the interface language. */
export function engineName(engine) {
  switch (engine) {
    case 'browser': return t('addons:dictation.engine.browser');
    case 'device': return t('addons:dictation.engine.device');
    default: return t('addons:dictation.engine.local');
  }
}
/** What leaves the device for this engine. */
export function enginePrivacy(engine) {
  switch (engine) {
    case 'browser': return t('addons:dictation.privacy.browser');
    // The Apple wording leaves Android out: App Review rejects an iOS build
    // that names it (guideline 2.3.10), and iOS only ever reaches Apple anyway.
    case 'device': return hidesOtherMobilePlatforms()
      ? t('addons:dictation.privacy.deviceApple')
      : t('addons:dictation.privacy.device');
    default: return t('addons:dictation.privacy.local');
  }
}
export function localCaptureProblem() {
  if (typeof window !== 'undefined' && isNativeApp() && getOS() === 'linux')
    return t('addons:dictation.problem.linux');
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === 'undefined'
  )
    return t('addons:dictation.problem.noMicrophone');
  return null;
}
export function availableEngines() {
  const native = typeof window !== 'undefined' && isNativeApp();
  const engines = [];
  if (
    !localCaptureProblem() &&
    typeof Worker !== 'undefined' &&
    typeof AudioContext !== 'undefined'
  )
    engines.push('local');
  if (!native && typeof window !== 'undefined' && browserRecognitionConstructor())
    engines.push('browser');
  return engines;
}
