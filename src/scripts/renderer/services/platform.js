import { desktopBridge } from '../desktop/bridge.js';
import { requireOnlineServices } from './onlinePolicy.js';

/** Whether this renderer can reach the Electron window's named preload. */
export function isDesktopApp() {
  return desktopBridge() !== undefined;
}

export const isNativeApp = isDesktopApp;

/** Open a user-selected URL in the system browser. */
export async function openExternal(url) {
  const { openUrl } = await import('../desktop/opener.js');
  await openUrl(url);
}

export function getOS() {
  const platform = desktopBridge()?.platform;
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  return 'unknown';
}

/** The Mac manual and release notes use the Apple edition's wording. */
export function hidesOtherMobilePlatforms() {
  return getOS() === 'macos';
}

export const PICTURE_ACCEPT = 'image/*, application/octet-stream';

export async function platformFetch(url, options) {
  requireOnlineServices();
  return fetch(url, options);
}
