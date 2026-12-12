import { getOS, isDesktopApp } from './platform.js';

/**
 * Stable per-installation device identifier sent on every auth request.
 *
 * The server uses (userId, deviceId) to:
 *   • notify the user by email when a new device signs in (default), or
 *   • require an emailed 6-digit code on every new device when the user
 *     has opted into two-factor verification.
 *
 * The id is generated once on first run and persisted in localStorage.
 * Clearing site data effectively forgets the device — that's by design;
 * a cleared client looks new to the server and the user gets notified.
 */

const STORAGE_KEY = 'opendraft:deviceId';
const NAME_KEY = 'opendraft:deviceName';

function randomId() {
  // crypto.randomUUID is available everywhere we ship (modern browsers,
  // Tauri's WKWebView, Android System WebView). The fallback only kicks
  // in for very old environments and is not security-critical — the id
  // is opaque to the user and rotated freely.
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch { /* ignore */ }
  return `dev-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

function detectPlatform() {
  try {
    const os = getOS();
    const label = { macos: 'macOS', windows: 'Windows', linux: 'Linux', android: 'Android', ios: 'iOS' }[os];
    if (isDesktopApp()) return `${label ?? 'Desktop'} (OpenDraft)`;
    return label ? `${label} browser` : 'Unknown';
  } catch {
    return 'Unknown';
  }
}

function defaultName() {
  const platform = detectPlatform();
  // Browser name as a coarse hint — better than "Unknown".
  let browser = '';
  try {
    const ua = navigator.userAgent || '';
    if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
  } catch { /* ignore */ }
  return browser ? `${platform} · ${browser}` : platform;
}

export function getDeviceId() {
  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    if (cached) return cached;
    const fresh = randomId();
    localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  } catch {
    // Private mode / disabled storage — fall back to an in-memory id.
    if (!(globalThis ).__opendraftDeviceIdMemo) {
      (globalThis ).__opendraftDeviceIdMemo = randomId();
    }
    return (globalThis ).__opendraftDeviceIdMemo;
  }
}

export function getDeviceName() {
  try {
    const cached = localStorage.getItem(NAME_KEY);
    if (cached) return cached;
  } catch { /* ignore */ }
  return defaultName();
}

export function setDeviceName(name) {
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
    else localStorage.removeItem(NAME_KEY);
  } catch { /* ignore */ }
}

export function getDevicePlatform() {
  return detectPlatform();
}


export function getDeviceInfo() {
  return {
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    platform: getDevicePlatform(),
  };
}
