/**
 * Test environment shims.
 *
 * The suite runs in Node’s test runner — no DOM, which keeps tests
 * fast and free of jsdom. But several pure-logic modules under test import a
 * Zustand store transitively, and those stores read `localStorage` at module
 * scope to hydrate user preferences.
 *
 * Rather than restructure production code to suit the tests, provide the one
 * browser API they touch. This is an in-memory implementation with the real
 * semantics: values are coerced to strings, a missing key returns null.
 */
class MemoryStorage  {
   store = new Map();

  get length() {
    return this.store.size;
  }

  clear() {
    this.store.clear();
  }

  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }

  key(index) {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key) {
    this.store.delete(key);
  }

  setItem(key, value) {
    this.store.set(key, String(value));
  }
}

// Node's experimental web storage can have no backing file or expose methods
// that cannot be stubbed. Give each test worker its own predictable storage.
Object.defineProperties(globalThis, {
  localStorage: { value: new MemoryStorage(), configurable: true },
  sessionStorage: { value: new MemoryStorage(), configurable: true },
});

/**
 * `navigator` became a Node global in 21. CI runs Node 20, where it is absent —
 * so anything reading it at module scope threw there while passing on a newer
 * local Node, and the suite went red only after it was pushed. `getOS()` reads
 * `navigator.userAgent`, and the clipboard tests stub `navigator.clipboard`, so
 * the shim carries a userAgent and stays writable for them to define onto.
 */
if (typeof globalThis.navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'node', maxTouchPoints: 0 },
    writable: true,
    configurable: true,
  });
}

/**
 * Use a browser origin by default. Desktop tests add the preload bridge
 * themselves and network tests stub their transport.
 */
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      location: { origin: 'http://localhost', href: 'http://localhost/', pathname: '/' },
      localStorage: globalThis.localStorage,
      sessionStorage: globalThis.sessionStorage,
      navigator: { userAgent: 'node' },
      atob: globalThis.atob,
      btoa: globalThis.btoa,
      console,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    },
    configurable: true,
  });
}

// ── i18n ──────────────────────────────────────────────────────────────────
// Modules outside React call `t()` at run time. Start i18next in English, as
// the app does before anything renders, so those modules return their English
// text (and the existing assertions on it keep holding).
import { initI18n } from '../i18n/index.js';
await initI18n();
