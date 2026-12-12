/**
 * Compatibility tracking for backward-compatibility fallbacks.
 *
 * Each subsystem records whether it is using the primary (modern) API
 * or a fallback implementation.  The About → Compatibility panel reads
 * this at runtime so developers can verify that no fallback is active
 * on a platform that should support the primary API.
 */


const entries = {};

/** Register or update a compatibility entry. */
export function setCompat(
  key,
  label,
  mode,
  primary,
  fallback,
  errorReason,
) {
  entries[key] = {
    label,
    mode,
    using: mode === 'primary' ? primary : fallback,
    primary,
    fallback,
    errorReason,
  };
}

/** Look up a single compatibility entry by key. */
export function getCompat(key) {
  return entries[key];
}

/** Return a snapshot of all registered entries (for the About dialog). */
export function getCompatEntries() {
  return Object.values(entries);
}

// ── Detect capabilities once at import time ─────────────────────────────────

/** Test whether crypto.randomUUID() is available. */
export function detectUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try { crypto.randomUUID(); return 'primary'; } catch { /* secure context required */ }
  }
  return 'fallback';
}

/** Test whether SubtleCrypto is available. */
export function detectHash() {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return 'primary';
  }
  return 'fallback';
}

/** Test whether the modern Clipboard API is available. */
export function detectClipboard() {
  return (navigator.clipboard && (window ).isSecureContext)
    ? 'primary'
    : 'fallback';
}

// Run detections and register entries immediately.
// Storage is registered later by initStorage().
const uuidMode = detectUuid();
setCompat('uuid', 'UUID Generation', uuidMode,
  'crypto.randomUUID()', 'crypto.getRandomValues() polyfill');

const hashMode = detectHash();
setCompat('hash', 'Content Hashing', hashMode,
  'SHA-256 (SubtleCrypto)', 'DJB2 (JS fallback)');

const clipMode = detectClipboard();
setCompat('clipboard', 'Clipboard', clipMode,
  'Clipboard API', 'document.execCommand() legacy');
