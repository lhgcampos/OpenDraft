/**
 * Ambient state for automatic backups: when the last snapshot landed, what
 * went wrong if one didn't, and whether the scheduler has given up.
 *
 * The anti-nagging rule lives here. A failed backup is not data loss — the
 * script is still saved in the library — so it must never block the editor or
 * repeat a toast every interval. Callers toast on the FIRST failure, stay quiet
 * for the next two, and on the third set `pausedByError`, which stops the
 * scheduler until the user changes a setting or backs up manually.
 */
import { create } from 'zustand';
import { t } from '../i18n/index.js';

/** Consecutive failures after which automatic backups stop trying. */
export const BACKUP_FAILURE_LIMIT = 3;


export const useBackupStatusStore = create((set, get) => ({
  lastSuccessAt: null,
  lastPath: null,
  lastError: null,
  consecutiveFailures: 0,
  pausedByError: false,
  documentOpenSeq: 0,

  noteDocumentOpened: () => set((s) => ({ documentOpenSeq: s.documentOpenSeq + 1 })),

  noteSuccess: (path) =>
    set({
      lastSuccessAt: Date.now(),
      lastPath: path,
      lastError: null,
      consecutiveFailures: 0,
      pausedByError: false,
    }),

  noteFailure: (message) => {
    const next = get().consecutiveFailures + 1;
    set({
      lastError: message,
      consecutiveFailures: next,
      pausedByError: next >= BACKUP_FAILURE_LIMIT,
    });
    return next;
  },

  resume: () => set({ consecutiveFailures: 0, pausedByError: false, lastError: null }),
}));

/**
 * Turn an OS error string into something a writer can act on. The Rust side
 * returns the raw `std::io::Error` text, which varies by platform but reliably
 * carries either an errno name or a numeric code.
 */
export function describeBackupError(raw) {
  const s = raw.toLowerCase();
  if (s.includes('enoent') || s.includes('os error 2') || s.includes('no such file')) {
    return t('messages:backup.error.missingFolder');
  }
  if (
    s.includes('eacces') || s.includes('eperm') ||
    s.includes('os error 13') || s.includes('os error 5') ||
    s.includes('permission denied') || s.includes('access is denied')
  ) {
    return t('messages:backup.error.noPermission');
  }
  if (s.includes('enospc') || s.includes('os error 28') || s.includes('no space')) {
    return t('messages:backup.error.diskFull');
  }
  if (s.includes('timed out') || s.includes('timeout')) {
    return t('messages:backup.error.noResponse');
  }
  return raw;
}
