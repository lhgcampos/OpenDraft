import { buildSetting } from '../buildEnvironment.js';
import { create } from 'zustand';
import { clearSignedOutAccount, recordSignedOutAccount } from '../services/signedOutAccount.js';
import { parseShortcut } from '../utils/shortcuts.js';
import { DEFAULT_ELEMENT_MENU_SHORTCUT } from '../utils/elementMenu.js';
import { normalizeMacros, } from '../utils/macros.js';
import { normalizeExportPresets, } from '../utils/exportPresets.js';
import { DEFAULT_FOLLOW_UP_WEEKS, MAX_FOLLOW_UP_WEEKS, clampFollowUpWeeks } from '../utils/submissionTracker.js';
import { normalizeSmartTypeLists, } from '../utils/smartTypeLists.js';


const STORAGE_KEY_URL = 'opendraft:collabServerUrl';
const STORAGE_KEY_AUTH = 'opendraft:collabAuth';
const STORAGE_KEY_EXPIRY = 'opendraft:defaultInviteExpiry';
const STORAGE_KEY_FORMATS = 'opendraft:enabledScriptFormats';
const STORAGE_KEY_DEFAULT_FORMAT = 'opendraft:defaultScriptFormat';
const STORAGE_KEY_FORMATS_INIT = 'opendraft:formatPreferencesInitialized';
const STORAGE_KEY_BACKUP_ENABLED = 'opendraft:backupEnabled';
const STORAGE_KEY_BACKUP_FOLDER = 'opendraft:backupFolder';
const STORAGE_KEY_BACKUP_FOLDER_LABEL = 'opendraft:backupFolderLabel';
const STORAGE_KEY_BACKUP_INTERVAL = 'opendraft:backupIntervalMinutes';
const STORAGE_KEY_BACKUP_RETENTION = 'opendraft:backupRetentionCount';
const STORAGE_KEY_BACKUP_IMAGES = 'opendraft:backupIncludeImages';
const STORAGE_KEY_BACKUP_UNSAVED = 'opendraft:backupUnsavedDocs';
const STORAGE_KEY_AUTO_SAVE_LIBRARY = 'opendraft:autoSaveLibrary';
const STORAGE_KEY_AUTO_SAVE_FILES = 'opendraft:autoSaveFiles';
const STORAGE_KEY_AUTO_SAVE_INTERVAL = 'opendraft:autoSaveIntervalSeconds';
const STORAGE_KEY_FOLLOW_UP_WEEKS = 'opendraft:followUpWeeks';
const STORAGE_KEY_DEFAULT_PROJECT_FOLDER = 'opendraft:defaultProjectFolder';
const STORAGE_KEY_DEFAULT_FILE_FORMAT = 'opendraft:defaultFileFormat';
const STORAGE_KEY_ELEMENT_MENU_ON_ENTER = 'opendraft:elementMenuOnEnter';
const STORAGE_KEY_AUTO_MERGE_EDITS = 'opendraft:autoMergeEdits';
const STORAGE_KEY_PRINT_VIA_PDF = 'opendraft:printViaPdf';
const STORAGE_KEY_PDF_TEXT_COLORS = 'opendraft:pdfTextColors';
const STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS = 'opendraft:docxExactHighlights';
const STORAGE_KEY_ELEMENT_MENU_SHORTCUT = 'opendraft:elementMenuShortcut';
const STORAGE_KEY_MACROS = 'opendraft:macros';
const STORAGE_KEY_EXPORT_PRESETS = 'opendraft:exportPresets';
const STORAGE_KEY_SMARTTYPE = 'opendraft:smartTypeLists';

export const BACKUP_INTERVAL_OPTIONS = [5, 10, 15, 30, 60] ;
/** 0 means "keep every snapshot". */
export const BACKUP_RETENTION_OPTIONS = [10, 25, 50, 100, 0] ;

export const AUTO_SAVE_INTERVAL_OPTIONS = [15, 30, 60, 120, 300] ;

const DEFAULT_BACKUP_INTERVAL_MINUTES = 10;
const DEFAULT_AUTO_SAVE_INTERVAL_SECONDS = 30;
const MIN_AUTO_SAVE_INTERVAL_SECONDS = 5;
const MAX_AUTO_SAVE_INTERVAL_SECONDS = 3600;
const DEFAULT_BACKUP_RETENTION = 25;

/**
 * Read a stored integer, clamped into a sane range.
 *
 * Corrupted or hand-edited localStorage must never yield a 0ms timer interval
 * or a negative retention count, so every read goes through this rather than a
 * bare parseInt.
 */
function loadClampedInt(key, fallback, min, max) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * The default invite expiry, in hours. Not an integer: 30 minutes is stored as
 * 0.5, which parseInt read back as 0 — so the choice showed in Settings but
 * the Share dialog fell back to 1 hour after a restart.
 */
function loadInviteExpiryHours() {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY_EXPIRY));
    return Number.isFinite(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}

/** Stored spec, the shipped default when nothing is stored, '' when switched off. */
function loadElementMenuShortcut() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ELEMENT_MENU_SHORTCUT);
    if (raw === null) return DEFAULT_ELEMENT_MENU_SHORTCUT;
    return raw && parseShortcut(raw) ? raw : '';
  } catch {
    return DEFAULT_ELEMENT_MENU_SHORTCUT;
  }
}

function loadSmartTypeLists() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SMARTTYPE);
    return normalizeSmartTypeLists(raw === null ? null : JSON.parse(raw));
  } catch {
    return normalizeSmartTypeLists(null);
  }
}

function loadMacros() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MACROS);
    return raw ? normalizeMacros(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function loadExportPresets() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EXPORT_PRESETS);
    return raw ? normalizeExportPresets(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function loadString(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function loadBool(key, fallback) {
  // Storage that throws (blocked, or a private window) must not take the whole
  // settings store down with it at load — the neighbouring loaders guard too.
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === '1';
  } catch {
    return fallback;
  }
}

function loadEnabledScriptFormats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FORMATS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
    }
  } catch { /* ignore */ }
  return [];
}

function loadDefaultScriptFormat() {
  try {
    return localStorage.getItem(STORAGE_KEY_DEFAULT_FORMAT) || null;
  } catch { /* ignore */ }
  return null;
}

// Same fallback as getCollabWsUrl() in config.ts, so Settings and invite links
// name the server the app actually connects to.
const DEFAULT_COLLAB_URL = buildSetting('OPENDRAFT_COLLAB_WS_URL') || 'wss://collab.open-draft.com';

function loadAuth() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUTH);
    if (raw) return JSON.parse(raw) ;
  } catch { /* ignore */ }
  return { accessToken: null, refreshToken: null, user: null };
}

export const useSettingsStore = create((set, get) => ({
  collabServerUrl: localStorage.getItem(STORAGE_KEY_URL) || DEFAULT_COLLAB_URL,
  setCollabServerUrl: (url) => {
    localStorage.setItem(STORAGE_KEY_URL, url);
    set({ collabServerUrl: url });
  },


  collabAuth: loadAuth(),
  setCollabAuth: (auth) => {
    localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(auth));
    // A fresh token from login/refresh is implicitly verified — the server
    // just issued it. Avoids a flicker where AuthIndicator briefly shows
    // "Local only" right after sign-in while we wait for /auth/me.
    set({ collabAuth: auth, authVerified: Boolean(auth.accessToken && auth.user) });
  },
  clearCollabAuth: (opts) => {
    if (opts?.deliberate) clearSignedOutAccount();
    else recordSignedOutAccount(get().collabAuth.user?.email);
    localStorage.removeItem(STORAGE_KEY_AUTH);
    set({
      collabAuth: { accessToken: null, refreshToken: null, user: null },
      authVerified: false,
    });
  },

  authVerified: false,
  setAuthVerified: (verified) => set({ authVerified: verified }),

  defaultInviteExpiry: loadInviteExpiryHours(),
  setDefaultInviteExpiry: (hours) => {
    localStorage.setItem(STORAGE_KEY_EXPIRY, String(hours));
    set({ defaultInviteExpiry: hours });
  },

  settingsOpen: false,
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  enabledScriptFormats: loadEnabledScriptFormats(),
  setEnabledScriptFormats: (ids) => {
    try { localStorage.setItem(STORAGE_KEY_FORMATS, JSON.stringify(ids)); } catch { /* ignore */ }
    // A default that is no longer on the list is no default at all — drop it
    // rather than leave the picker pointing at a format the writer just
    // switched off.
    const current = get().defaultScriptFormat;
    if (current && !ids.includes(current)) {
      try { localStorage.removeItem(STORAGE_KEY_DEFAULT_FORMAT); } catch { /* ignore */ }
      set({ enabledScriptFormats: ids, defaultScriptFormat: null });
      return;
    }
    set({ enabledScriptFormats: ids });
  },

  defaultScriptFormat: loadDefaultScriptFormat(),
  setDefaultScriptFormat: (id) => {
    try {
      if (id) localStorage.setItem(STORAGE_KEY_DEFAULT_FORMAT, id);
      else localStorage.removeItem(STORAGE_KEY_DEFAULT_FORMAT);
    } catch { /* ignore */ }
    set({ defaultScriptFormat: id });
  },

  formatPreferencesInitialized: localStorage.getItem(STORAGE_KEY_FORMATS_INIT) === '1',
  setFormatPreferencesInitialized: (v) => {
    try { localStorage.setItem(STORAGE_KEY_FORMATS_INIT, v ? '1' : '0'); } catch { /* ignore */ }
    set({ formatPreferencesInitialized: v });
  },

  // ── Automatic backups ────────────────────────────────────────────────
  backupEnabled: loadBool(STORAGE_KEY_BACKUP_ENABLED, false),
  setBackupEnabled: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_ENABLED, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupEnabled: v });
  },

  backupFolder: localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER) || '',
  backupFolderLabel:
    localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER_LABEL) ||
    // Folders chosen before mobile backups existed are desktop paths, which are
    // their own label.
    localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER) || '',
  setBackupFolder: (handle, label) => {
    const shown = label ?? handle;
    try {
      localStorage.setItem(STORAGE_KEY_BACKUP_FOLDER, handle);
      localStorage.setItem(STORAGE_KEY_BACKUP_FOLDER_LABEL, shown);
    } catch { /* ignore */ }
    set({ backupFolder: handle, backupFolderLabel: shown });
  },

  backupIntervalMinutes: loadClampedInt(STORAGE_KEY_BACKUP_INTERVAL, DEFAULT_BACKUP_INTERVAL_MINUTES, 1, 240),
  setBackupIntervalMinutes: (m) => {
    const clamped = Math.min(240, Math.max(1, m));
    try { localStorage.setItem(STORAGE_KEY_BACKUP_INTERVAL, String(clamped)); } catch { /* ignore */ }
    set({ backupIntervalMinutes: clamped });
  },

  backupRetentionCount: loadClampedInt(STORAGE_KEY_BACKUP_RETENTION, DEFAULT_BACKUP_RETENTION, 0, 1000),
  setBackupRetentionCount: (n) => {
    const clamped = Math.min(1000, Math.max(0, n));
    try { localStorage.setItem(STORAGE_KEY_BACKUP_RETENTION, String(clamped)); } catch { /* ignore */ }
    set({ backupRetentionCount: clamped });
  },

  backupIncludeImages: loadBool(STORAGE_KEY_BACKUP_IMAGES, true),
  setBackupIncludeImages: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_IMAGES, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupIncludeImages: v });
  },

  backupUnsavedDocs: loadBool(STORAGE_KEY_BACKUP_UNSAVED, true),
  setBackupUnsavedDocs: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_UNSAVED, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupUnsavedDocs: v });
  },

  // ── Saving ────────────────────────────────────────────────────────────
  autoSaveLibrary: loadBool(STORAGE_KEY_AUTO_SAVE_LIBRARY, true),
  setAutoSaveLibrary: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_LIBRARY, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoSaveLibrary: v });
  },

  autoSaveFiles: loadBool(STORAGE_KEY_AUTO_SAVE_FILES, false),
  setAutoSaveFiles: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_FILES, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoSaveFiles: v });
  },

  autoSaveIntervalSeconds: loadClampedInt(
    STORAGE_KEY_AUTO_SAVE_INTERVAL,
    DEFAULT_AUTO_SAVE_INTERVAL_SECONDS,
    MIN_AUTO_SAVE_INTERVAL_SECONDS,
    MAX_AUTO_SAVE_INTERVAL_SECONDS,
  ),
  setAutoSaveIntervalSeconds: (sec) => {
    const clamped = Math.min(MAX_AUTO_SAVE_INTERVAL_SECONDS, Math.max(MIN_AUTO_SAVE_INTERVAL_SECONDS, sec));
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_INTERVAL, String(clamped)); } catch { /* ignore */ }
    set({ autoSaveIntervalSeconds: clamped });
  },

  followUpWeeks: loadClampedInt(STORAGE_KEY_FOLLOW_UP_WEEKS, DEFAULT_FOLLOW_UP_WEEKS, 1, MAX_FOLLOW_UP_WEEKS),
  setFollowUpWeeks: (weeks) => {
    const clamped = clampFollowUpWeeks(weeks);
    try { localStorage.setItem(STORAGE_KEY_FOLLOW_UP_WEEKS, String(clamped)); } catch { /* ignore */ }
    set({ followUpWeeks: clamped });
  },

  defaultProjectFolder: loadString(STORAGE_KEY_DEFAULT_PROJECT_FOLDER, ''),
  setDefaultProjectFolder: (path) => {
    try { localStorage.setItem(STORAGE_KEY_DEFAULT_PROJECT_FOLDER, path); } catch { /* ignore */ }
    set({ defaultProjectFolder: path });
  },

  defaultFileFormat: loadString(STORAGE_KEY_DEFAULT_FILE_FORMAT, 'odraft'),
  setDefaultFileFormat: (format) => {
    try { localStorage.setItem(STORAGE_KEY_DEFAULT_FILE_FORMAT, format); } catch { /* ignore */ }
    set({ defaultFileFormat: format });
  },

  elementMenuOnEnter: loadBool(STORAGE_KEY_ELEMENT_MENU_ON_ENTER, true),
  setElementMenuOnEnter: (v) => {
    try { localStorage.setItem(STORAGE_KEY_ELEMENT_MENU_ON_ENTER, v ? '1' : '0'); } catch { /* ignore */ }
    set({ elementMenuOnEnter: v });
  },

  autoMergeEdits: loadBool(STORAGE_KEY_AUTO_MERGE_EDITS, true),
  setAutoMergeEdits: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_MERGE_EDITS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoMergeEdits: v });
  },

  printViaPdf: loadBool(STORAGE_KEY_PRINT_VIA_PDF, true),
  setPrintViaPdf: (v) => {
    try { localStorage.setItem(STORAGE_KEY_PRINT_VIA_PDF, v ? '1' : '0'); } catch { /* ignore */ }
    set({ printViaPdf: v });
  },

  pdfTextColors: loadBool(STORAGE_KEY_PDF_TEXT_COLORS, true),
  setPdfTextColors: (v) => {
    try { localStorage.setItem(STORAGE_KEY_PDF_TEXT_COLORS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ pdfTextColors: v });
  },

  docxExactHighlights: loadBool(STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS, false),
  setDocxExactHighlights: (v) => {
    try { localStorage.setItem(STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ docxExactHighlights: v });
  },

  elementMenuShortcut: loadElementMenuShortcut(),
  setElementMenuShortcut: (spec) => {
    // '' is a real value here — it means "no shortcut" — so it is stored rather
    // than removed, or the default would come back on the next launch.
    const clean = spec && parseShortcut(spec) ? spec : '';
    try { localStorage.setItem(STORAGE_KEY_ELEMENT_MENU_SHORTCUT, clean); } catch { /* ignore */ }
    set({ elementMenuShortcut: clean });
  },

  smartTypeLists: loadSmartTypeLists(),
  setSmartTypeLists: (lists) => {
    const clean = normalizeSmartTypeLists(lists);
    // Persist before changing the editor's vocabulary. The settings form keeps
    // its draft and shows an error if the device cannot save the lists.
    localStorage.setItem(STORAGE_KEY_SMARTTYPE, JSON.stringify(clean));
    set({ smartTypeLists: clean });
  },

  macros: loadMacros(),
  setMacros: (macros) => {
    const clean = normalizeMacros(macros);
    try { localStorage.setItem(STORAGE_KEY_MACROS, JSON.stringify(clean)); } catch { /* ignore */ }
    set({ macros: clean });
  },

  exportPresets: loadExportPresets(),
  setExportPresets: (presets) => {
    const clean = normalizeExportPresets(presets);
    try { localStorage.setItem(STORAGE_KEY_EXPORT_PRESETS, JSON.stringify(clean)); } catch { /* ignore */ }
    set({ exportPresets: clean });
  },
}));

/**
 * Keep every tab and window on the same session. Each one reads the auth
 * pair from localStorage once, at load; refresh tokens are single-use, so a
 * tab still holding the pair another tab has since rotated would be refused
 * on its next refresh and sign the user out everywhere. The `storage` event
 * fires in every *other* same-origin document when one of them writes the
 * key, so a refresh, sign-in or sign-out in one tab reaches all of them.
 * (A null key means localStorage was cleared outright.)
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== STORAGE_KEY_AUTH) return;
    try {
      const auth = loadAuth();
      useSettingsStore.setState({
        collabAuth: auth,
        authVerified: Boolean(auth.accessToken && auth.user),
      });
    } catch (err) {
      console.error('[settings] could not sync the session from another tab:', err);
    }
  });
}
