import { desktopBridge } from '../desktop/bridge.js';
import { requireOnlineServices } from './onlinePolicy.js';

/** Whether the host provides native services for this renderer. */
export function isNativeApp() {
  return desktopBridge() !== undefined;
}

/** Whether a native host is running on a mobile OS. */
export function isNativeMobile() {
  if (!isNativeApp()) return false;
  const os = getOS();
  return os === 'android' || os === 'ios';
}

/** Open a user-selected URL in the system browser. */
export async function openExternal(url) {
  if (!isNativeApp()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const { openUrl } = await import('../desktop/opener.js');
  await openUrl(url);
}

/** Whether the native host is a desktop app. */
export function isDesktopApp() {
  return isNativeApp() && !isNativeMobile();
}

/** Whether the frontend runs in a browser. */
export function isWeb() {
  return !isNativeApp();
}

/** Detects the OS from the user agent. */
export function getOS() {
  const platform = desktopBridge()?.platform;
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  // iPadOS 13+ uses a desktop-class user agent containing "Macintosh".
  // Detect it via touch support — real Macs have maxTouchPoints === 0.
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  if (/macintosh|mac os x/i.test(ua)) return 'macos';
  if (/windows/i.test(ua)) return 'windows';
  if (/linux/i.test(ua)) return 'linux';
  return 'unknown';
}

/**
 * Whether the app has to draw its own text-selection handles (issue #108).
 *
 * iPadOS puts no selection grabbers on a range selected inside this web view:
 * the text highlights and that is all, so neither end of the selection can be
 * nudged without starting again. Every other web view on the device is left
 * alone — Android's draws its own, and so does Safari, and a second pair drawn
 * over those would be two live handles at each end.
 */
export function needsSelectionHandles() {
  return isNativeApp() && getOS() === 'ios';
}

/** iPadOS can send a desktop-class user agent. Touch distinguishes it from a Mac. */
export function isIpad() {
  const ua = navigator.userAgent || '';
  if (/iphone|ipod/i.test(ua)) return false;
  if (/ipad/i.test(ua)) return true;
  return /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

/** Whether to offer Apple Pencil handwriting input on this device. */
export const supportsApplePencil = isIpad;

/**
 * Whether this device can show more than one OpenDraft window (issue #63).
 *
 */
export async function supportsMultipleWindows() {
  return isDesktopApp();
}

/**
 * Whether user-facing text must not name another mobile platform.
 *
 * App Review rejects an iOS or Mac App Store build that mentions Android
 * anywhere a user can see it — release notes, help text, the user manual —
 * under guideline 2.3.10. So the iOS and macOS apps leave out wording that
 * names Android (`<NotOnApple>` in release notes, `data-platform="android"` in
 * the manual). The Mac download shares the Mac App Store's frontend, so it is
 * covered too; nobody on a Mac misses an Android fix. The browser and every
 * other app keep the full text.
 */
export function hidesOtherMobilePlatforms() {
  if (!isNativeApp()) return false;
  const os = getOS();
  return os === 'ios' || os === 'macos';
}

export const PICTURE_ACCEPT = 'image/*, application/octet-stream';

export async function platformFetch(url, options) {
  requireOnlineServices();
  return fetch(url, options);
}
