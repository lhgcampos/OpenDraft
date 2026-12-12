/**
 * Cached demo-mode flag from the backend.
 *
 * The backend returns `demo: true` from /api/demo-info only when the DEMO_MODE
 * env var is set. Before we relied on string-matching the collab server URL
 * against a specific Cloud Run instance, which false-positived whenever a
 * user's settings still pointed at that URL — even in normal mode.
 *
 * The flag is fetched once per page load and cached. Callers that need it
 * synchronously (e.g. during render) should read `isDemoMode()` after the
 * module has been initialized via `initDemoInfo()`.
 */

import { api, } from './api.js';

let cached = null;
let pending = null;

export async function initDemoInfo() {
  if (cached) return cached;
  if (pending) return pending;
  pending = api.getDemoInfo()
    .then((info) => { cached = info; return info; })
    .catch(() => {
      const fallback = { demo: false, message: null };
      cached = fallback;
      return fallback;
    })
    .finally(() => { pending = null; });
  return pending;
}

export function isDemoMode() {
  return Boolean(cached?.demo);
}

export function demoMessage() {
  return cached?.message ?? null;
}
