import { desktopBridge } from '../desktop/bridge';
import { requireOnlineServices } from './onlinePolicy';

/** Whether the host provides native services for this renderer. */
export function isNativeApp(): boolean {
  return desktopBridge() !== undefined;
}

/** Whether a native host is running on a mobile OS. */
export function isNativeMobile(): boolean {
  if (!isNativeApp()) return false;
  const os = getOS();
  return os === 'android' || os === 'ios';
}

/** Open a user-selected URL in the system browser. */
export async function openExternal(url: string): Promise<void> {
  if (!isNativeApp()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const { openUrl } = await import('../desktop/opener');
  await openUrl(url);
}

/** Whether the native host is a desktop app. */
export function isDesktopApp(): boolean {
  return isNativeApp() && !isNativeMobile();
}

/** How File → Print reaches a printer on this platform. */
export type PrintRoute =
  /** The web view's own print dialog. Desktop and browsers. */
  | 'dialog'
  /** iOS: the exported PDF, handed to the share sheet that carries AirPrint. */
  | 'ios-share-sheet'
  /** Android: the exported PDF, handed to the system print service. */
  | 'android-print-service';

/** How the host opens its print dialog. */
export function printRoute(): PrintRoute {
  if (isNativeApp()) {
    const os = getOS();
    if (os === 'ios') return 'ios-share-sheet';
    if (os === 'android') return 'android-print-service';
  }
  return 'dialog';
}

/** Whether the frontend runs in a browser. */
export function isWeb(): boolean {
  return !isNativeApp();
}

/** Detects the OS from the user agent. */
export function getOS(): 'macos' | 'windows' | 'linux' | 'android' | 'ios' | 'unknown' {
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
export function needsSelectionHandles(): boolean {
  return isNativeApp() && getOS() === 'ios';
}

/** iPadOS can send a desktop-class user agent. Touch distinguishes it from a Mac. */
export function isIpad(): boolean {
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
 * Always true on desktop. On mobile it has to be asked of the platform: iPadOS
 * can tile a second scene but iPhone cannot, and Android needs API 32+. Where
 * the answer is no, a second window would simply cover the document the writer
 * was editing with no way back, so "New Window" is hidden instead.
 */
export async function supportsMultipleWindows(): Promise<boolean> {
  if (!isNativeApp()) return false;
  if (isDesktopApp()) return true;
  try {
    const { invoke } = await import('../desktop/bridge');
    return await invoke<boolean>('supports_multiple_windows');
  } catch (err) {
    // An older build without the command, or the check failed: offering a
    // window that cannot open is worse than not offering one.
    console.warn('[platform] could not check multi-window support:', err);
    return false;
  }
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
export function hidesOtherMobilePlatforms(): boolean {
  if (!isNativeApp()) return false;
  const os = getOS();
  return os === 'ios' || os === 'macos';
}

export const PICTURE_ACCEPT = 'image/*, application/octet-stream';

export async function platformFetch(url: string, options?: RequestInit): Promise<Response> {
  requireOnlineServices();
  return fetch(url, options);
}
