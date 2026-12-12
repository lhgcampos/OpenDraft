import { getDesktop } from '../desktop/bridge.js';
import { create } from 'zustand';

import { useShallow } from 'zustand/react/shallow';
import { skipUnchanged } from './skipUnchanged.js';
import { uuid } from '../utils/uuid.js';
import { characterKey } from '../utils/nodeText.js';
import { cleanCostumes, mergeCostumes, } from '../utils/characterCostumes.js';
import { newPlotline, normalizePlotlines, } from '../utils/plotlines.js';
import { normalizeSchedule, } from '../utils/shootingSchedule.js';
import { applyAppearance, applyNativeTheme, readAppearance, saveAppearance, themeOf, } from '../utils/appearance.js';
import { DEFAULT_SCRIPT_PROFILE, normalizeScriptProfile, } from '../utils/scriptProfile.js';
import { DEFAULT_REVISION_COLOR, DEFAULT_REVISION_SETTINGS, nextRevisionColor, } from '../editor/revisionColors.js';
import { spellChecker, PROJECT_DICT_TARGET } from '../editor/spellchecker.js';
import { findLanguage, urlsFor } from '../editor/languageCatalog.js';
import { isPhoneDevice } from '../utils/phoneDevice.js';
import { DOCK_LAYOUT_MAX_COMPACT } from '../hooks/useWorkspaceDocks.js';
import { currentPostureKey, currentZoomLayout, postureChoices, migratePosturePreferences, savePostureChoice, } from '../utils/posturePreferences.js';
import {
  NOTE_NUMBER_FORMATS,


} from '../utils/noteNumbering.js';
import { normalizeNoteThread, } from '../utils/noteThreads.js';
import {
  defaultToolbarLayout,
  findToolbarPreset,
  normaliseSavedToolbarLayouts,
  normaliseToolbarLayout,


} from '../utils/toolbarLayout.js';
import {
  isWorkspacePreset,
  normaliseSavedWorkspaceLayouts,
  normaliseWorkspaceLayout,
  workspacePreset,


} from '../utils/workspaceLayout.js';
import { useSettingsStore } from './settingsStore.js';
import { t } from '../i18n/index.js';

/** The zoom saved for a layout; Speed uses the page zoom until it has its own. */
function savedZoom(saved, layout) {
  return (layout === 'phone' ? saved.phoneZoomLevel : layout === 'speed' ? (saved.speedZoomLevel ?? saved.zoomLevel) : saved.zoomLevel) ?? 100;
}

// ── View-state persistence helpers ──
const VIEW_STATE_KEY = 'opendraft:viewState';


/** `history` with `color` recorded, if it isn't already. */
export function withRevisionColor(history, color) {
  if (history.some((h) => h.color === color)) return history;
  return [...history, { color, date: new Date().toISOString() }];
}


const DEFAULT_SPELLING_SETTINGS = {
  flagProperNouns: false,
};
function loadViewState() {
  try {
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}
function saveViewState(patch) {
  try {
    const current = loadViewState();
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch { /* localStorage unavailable */ }
}
const _vs = loadViewState();

/** A deep copy of plain saved data, so a stored layout never shares arrays with the live one. */
function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value)) ;
}

/**
 * How tight the chrome is before the writer says otherwise.
 *
 * Compact suits a mouse, which lands wherever it is pointed. A finger does not:
 * the compact toolbar's controls are 22px tall, well under the ~44px both Apple
 * and Google put the floor at, and on an iPad that is the difference between
 * tapping the font picker and tapping the element menu beside it. Touch gets
 * comfortable to start with; the View menu still moves it either way, and the
 * choice is remembered once made.
 */
function defaultToolbarMode() {
  try {
    if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) {
      return 'comfortable';
    }
  } catch {
    // matchMedia unavailable (a test runner) — a mouse is the safer assumption.
  }
  return 'compact';
}

/**
 * How the script is laid out on screen.
 *
 * `page` draws real 8.5" sheets — what prints. `phone` reflows the same script
 * to the width of a phone at full-size text, with the page breaks drawn as
 * dividers. `speed` is the page's sheet without page breaks: one continuous
 * scroll for drafting. Pagination, page count and every export are the same in
 * all three; only the drawing differs. Phones start in the phone view, because
 * a whole page fitted to one is 8px text (Play Store review, Oct 2026).
 */


function defaultViewLayout() {
  return isPhoneDevice() ? 'phone' : 'page';
}
const initialViewLayout = _vs.viewLayout ?? defaultViewLayout();

// ── Custom dictionary library (named global word lists) ──
const DICTS_KEY = 'opendraft:dictionaries';
const LEGACY_DICT_KEY = 'opendraft:customDictionary';

function loadCustomDictionaries() {
  try {
    const raw = localStorage.getItem(DICTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const out = {};
        for (const [name, words] of Object.entries(parsed)) {
          if (Array.isArray(words)) out[name] = words.filter((w) => typeof w === 'string');
        }
        return out;
      }
    }
    // Migrate the legacy single-global dictionary into a "Personal" entry.
    const legacy = localStorage.getItem(LEGACY_DICT_KEY);
    if (legacy) {
      try {
        const arr = JSON.parse(legacy);
        if (Array.isArray(arr)) {
          const migrated = { Personal: arr.filter((w) => typeof w === 'string') };
          localStorage.setItem(DICTS_KEY, JSON.stringify(migrated));
          return migrated;
        }
      } catch { /* fall through */ }
    }
  } catch { /* localStorage unavailable */ }
  return {};
}

function saveCustomDictionaries(dicts) {
  try {
    localStorage.setItem(DICTS_KEY, JSON.stringify(dicts));
  } catch { /* localStorage unavailable */ }
}

const _initialDicts = loadCustomDictionaries();
// Push the loaded library to the spell checker immediately so it's in effect
// before any document is opened.
spellChecker.setGlobalDictionaries(_initialDicts);

// ── Add-to-Dictionary targets (global setting) ──
// Tracks which dictionaries the "Add to Dictionary" action writes to. Members
// are either PROJECT_DICT_TARGET or a global-dictionary name.
const ADD_TARGETS_KEY = 'opendraft:addTargets';
function loadAddTargets() {
  try {
    const raw = localStorage.getItem(ADD_TARGETS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.every((s) => typeof s === 'string') && arr.length > 0) {
        return arr;
      }
    }
  } catch { /* fall through */ }
  return [PROJECT_DICT_TARGET];
}
function saveAddTargets(targets) {
  try { localStorage.setItem(ADD_TARGETS_KEY, JSON.stringify(targets)); } catch { /* noop */ }
}
const _initialAddTargets = loadAddTargets();
spellChecker.setAddTargets(_initialAddTargets);

// ── Installed-language tracking (persisted set of language codes the user
//    has downloaded; the actual .aff/.dic blobs live in IndexedDB). ──
const INSTALLED_LANGS_KEY = 'opendraft:installedLanguages';
function loadInstalledLanguages() {
  try {
    const raw = localStorage.getItem(INSTALLED_LANGS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter((s) => typeof s === 'string');
    }
  } catch { /* noop */ }
  return [];
}
function saveInstalledLanguages(codes) {
  try { localStorage.setItem(INSTALLED_LANGS_KEY, JSON.stringify(codes)); } catch { /* noop */ }
}

/** Built-in screenplay element types — fixed set, hardcoded as Tiptap extensions. */


/** Display labels for built-in element types. Keyed permissively as `string` so callers
 *  can index with any `ElementType` (custom ids return undefined; pair with `|| fallback`). */
export const ELEMENT_LABELS = {
  sceneHeading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  dialogue: 'Dialogue',
  parenthetical: 'Parenthetical',
  transition: 'Transition',
  // "General" is Final Draft's own term and stays the interchange key, but on
  // its own it says nothing about what the element is for. Fade In calls the
  // same thing "Normal Text", which is why writers coming from it could not
  // find this (issue #77). The suffix is display only — the id stays `general`.
  general: 'General (Unformatted text)',
  shot: 'Shot',
  newAct: 'New Act',
  endOfAct: 'End of Act',
  lyrics: 'Lyrics',
  showEpisode: 'Show/Episode',
  castList: 'Cast List',
  section: 'Section (Outline)',
  note: 'Note (Not printed)',
  titlePage: 'Title Page',
};

/** Header/footer content for left, center, right positions.
 *  Dynamic fields: {page} = page number, {pages} = total pages,
 *  {title} = document title, {date} = current date, {revision} = revision color. */


export const DEFAULT_HEADER_CONTENT = {
  left: '',
  center: '',
  right: '{page}.',
};

export const DEFAULT_FOOTER_CONTENT = {
  left: '',
  center: '',
  right: '',
};

/** "Mores & Continueds" config (per-document, like Final Draft). Controls the two
 *  independent kinds of dialogue continuation and their marker text. Note: the
 *  character (CONT'D) never carries across a scene heading — that is a fixed
 *  industry rule, not a setting. */


export const DEFAULT_MORES_CONTDS = {
  characterContd: true,
  dialogueBreakContd: true,
  contdText: "(CONT'D)",
  moreText: '(MORE)',
};

/** Always returns a complete MoresContds, filling any missing/legacy fields with
 *  defaults so older documents (saved before this feature) behave sensibly. */
export function resolveMoresContds(layout) {
  const m = layout?.moresContds;
  const resolved = { ...DEFAULT_MORES_CONTDS, ...(m ?? {}) };
  if (!resolved.contdText.trim()) resolved.contdText = DEFAULT_MORES_CONTDS.contdText;
  if (!resolved.moreText.trim()) resolved.moreText = DEFAULT_MORES_CONTDS.moreText;
  return resolved;
}

/**
 * Footnote / endnote configuration, mirroring Word's Footnote and Endnote
 * dialog.
 *
 * `enabled` is the master switch and is OFF by default, which together with a
 * note's own `printInScript` flag (also off by default) is what guarantees that
 * a document written before this feature existed paginates and exports exactly
 * as it always did.
 */


export const DEFAULT_FOOTNOTES = {
  enabled: false,
  placement: 'footnote',
  numberFormat: 'arabic',
  markerStyle: 'superscript',
  startAt: 1,
  numbering: 'continuous',
  includeInExports: true,
};

/** Always returns a complete FootnoteSettings, filling missing/legacy fields with
 *  defaults so a document saved before this existed reads back as "off" rather
 *  than as undefined. Invalid enum values fall back rather than propagating. */
export function resolveFootnotes(layout) {
  const f = { ...DEFAULT_FOOTNOTES, ...(layout?.footnotes ?? {}) };
  const n = Number(f.startAt);
  f.startAt = Number.isFinite(n) ? Math.min(9999, Math.max(1, Math.round(n))) : 1;
  if (f.placement !== 'endnote') f.placement = 'footnote';
  if (f.markerStyle !== 'bracketed') f.markerStyle = 'superscript';
  if (!NOTE_NUMBER_FORMATS.some((x) => x.id === f.numberFormat)) f.numberFormat = 'arabic';
  // Endnotes are one list at the end of the script; there is no page to restart
  // on, and Word greys the control out for the same reason.
  if (f.placement === 'endnote' || f.numbering !== 'restartEachPage') f.numbering = 'continuous';
  f.enabled = f.enabled === true;
  f.includeInExports = f.includeInExports !== false;
  return f;
}


export const DEFAULT_PAGE_LAYOUT = {
  pageWidth: 8.5,
  pageHeight: 11,
  topMargin: 72,
  bottomMargin: 72,
  headerMargin: 36,
  footerMargin: 36,
  leftMargin: 1.50,       // Final Draft default LeftIndent for Action
  rightMargin: 1.0,       // US Letter screenplay standard
  headerContent: { ...DEFAULT_HEADER_CONTENT },
  footerContent: { ...DEFAULT_FOOTER_CONTENT },
  headerStartPage: 2,
  footerStartPage: 1,
  startingPageNumber: 1,
  moresContds: { ...DEFAULT_MORES_CONTDS },
  footnotes: { ...DEFAULT_FOOTNOTES },
};

/** Header/footer settings with every legacy gap filled in. Documents saved
 *  before a given field existed read back as the default rather than NaN or
 *  undefined, which is what every consumer (editor, PDF, DOCX) relies on. */


export function resolveHeaderFooter(layout) {
  const clampPage = (v, fallback) => {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(9999, Math.max(1, Math.round(n)));
  };
  return {
    headerContent: { ...DEFAULT_HEADER_CONTENT, ...(layout?.headerContent ?? {}) },
    footerContent: { ...DEFAULT_FOOTER_CONTENT, ...(layout?.footerContent ?? {}) },
    headerStartPage: clampPage(layout?.headerStartPage, 2),
    footerStartPage: clampPage(layout?.footerStartPage, 1),
    startingPageNumber: clampPage(layout?.startingPageNumber, 1),
  };
}

/** The number printed on a script page. `index` is 1-based within the script,
 *  ignoring the title page; the offset shifts it so the first sheet can read as
 *  a later page. */
export function printedPageNumber(index, startingPageNumber) {
  return index + startingPageNumber - 1;
}

/** Resolve the dynamic field placeholders in one header/footer slot. Shared by
 *  the editor, the PDF exporter and the settings preview so all three agree on
 *  what a template renders to. `pageNum`/`totalPages` are PRINTED numbers —
 *  already shifted by the starting-number offset. */
export function resolveHFFields(
  text,
  /** A number, or a locked page's label such as "12A". */
  pageNum,
  totalPages,
  title,
  revisionColor,
) {
  if (!text) return '';
  return text
    .replace(/\{page\}/gi, String(pageNum))
    .replace(/\{pages\}/gi, String(totalPages))
    .replace(/\{title\}/gi, title)
    .replace(/\{date\}/gi, new Date().toLocaleDateString())
    .replace(/\{revision\}/gi, revisionColor);
}

/** True when a band with this content should be drawn on the given printed page. */
export function showsHeaderFooter(
  content,
  printedPage,
  startPage,
) {
  if (!content.left && !content.center && !content.right) return false;
  return printedPage >= startPage;
}


/** Lists the editor rebuilds from the document on every edit, which mostly leaves them as they were. */
function sameItems(a, b, eq = Object.is) {
  return a.length === b.length && a.every((x, i) => eq(x, b[i]));
}

const sameScene = (x, y) =>
  x.id === y.id && x.heading === y.heading && x.sceneNumber === y.sceneNumber
  && x.color === y.color && x.synopsis === y.synopsis
  && sameItems(x.plotlineIds ?? [], y.plotlineIds ?? []);

export const NOTE_COLORS = [
  { name: 'Yellow', hex: '#f4d35e' },
  { name: 'Red', hex: '#e06060' },
  { name: 'Blue', hex: '#6fa8dc' },
  { name: 'Green', hex: '#6abf69' },
  { name: 'Orange', hex: '#e89b4f' },
  { name: 'Purple', hex: '#b58ee0' },
] ;


/** Whether a note actually reaches the page.
 *
 *  Nothing should test `printInScript` directly: an empty note is never worth a
 *  number, and the placeholder records that orphan reconciliation synthesises
 *  for a mark with no note have empty content by construction. */
export function noteWillPrint(note) {
  return !!note && note.printInScript === true && note.content.trim().length > 0;
}

/** Where this note actually goes: its own choice, or the document's. */
export function effectiveNotePlacement(
  note,
  settings,
) {
  return note?.printPlacement ?? settings.placement;
}

/**
 * The name notes and replies written here are signed with: the name this
 * window joined the collaboration session under, else the signed-in account's
 * display name, else nothing — a writer who never signs in is not asked for a
 * name, and their notes simply carry none.
 */
export function currentNoteAuthor() {
  const self = useEditorStore.getState().collabSelfName?.trim();
  if (self) return self;
  return useSettingsStore.getState().collabAuth.user?.displayName?.trim() ?? '';
}

/** Filter state that can be set externally (e.g. from context menu) */


/** Whether a general note reaches the page. Same rule as an anchored one:
 *  an empty note is never worth a number. */
export function generalNoteWillPrint(note) {
  return !!note && note.printInScript === true && note.content.trim().length > 0;
}

// ── Production Tagging (Final Draft TagData) ──


export const DEFAULT_TAG_CATEGORIES = [
  { id: 'cast', name: 'Cast', color: '#e06060', isBuiltIn: true },
  { id: 'extras', name: 'Extras', color: '#c0392b', isBuiltIn: true },
  { id: 'stunts', name: 'Stunts', color: '#e74c3c', isBuiltIn: true },
  { id: 'vehicles', name: 'Vehicles', color: '#e06c9f', isBuiltIn: true },
  { id: 'props', name: 'Props', color: '#9370DB', isBuiltIn: true },
  { id: 'special-effects', name: 'Special Effects', color: '#5dade2', isBuiltIn: true },
  { id: 'costumes', name: 'Costumes', color: '#1abc9c', isBuiltIn: true },
  { id: 'makeup', name: 'Makeup/Hair', color: '#45b39d', isBuiltIn: true },
  { id: 'animals', name: 'Animals', color: '#6abf69', isBuiltIn: true },
  { id: 'animal-handler', name: 'Animal Handler', color: '#27ae60', isBuiltIn: true },
  { id: 'music', name: 'Music', color: '#f4d35e', isBuiltIn: true },
  { id: 'sound', name: 'Sound', color: '#f0b429', isBuiltIn: true },
  { id: 'set-dressing', name: 'Set Dressing', color: '#d4a373', isBuiltIn: true },
  { id: 'greenery', name: 'Greenery', color: '#2ecc71', isBuiltIn: true },
  { id: 'special-equipment', name: 'Special Equipment', color: '#8e44ad', isBuiltIn: true },
  { id: 'security', name: 'Security', color: '#7f8c8d', isBuiltIn: true },
  { id: 'additional-labor', name: 'Additional Labor', color: '#95a5a6', isBuiltIn: true },
  { id: 'vfx', name: 'Visual Effects', color: '#3498db', isBuiltIn: true },
  { id: 'optical-fx', name: 'Optical FX', color: '#ADD8E6', isBuiltIn: true },
  { id: 'mechanical-fx', name: 'Mechanical FX', color: '#4169E1', isBuiltIn: true },
];


/**
 * A character profile read back from a saved script, as the fields
 * upsertCharacterProfile takes.
 *
 * Every field is carried, including ones added after a script was written
 * (the Table Read voice, issue #131). The two loaders in ScreenplayEditor
 * used to copy the fields one by one, and a field missing from their list was
 * silently dropped on open — then gone for good at the next save.
 */
export function savedProfileFields(prof) {
  const str = (v) => (typeof v === 'string' ? v : '');
  const fields = {
    description: str(prof.description),
    color: str(prof.color),
    highlighted: prof.highlighted === true,
    gender: str(prof.gender),
    age: str(prof.age),
    role: str(prof.role),
    backstory: str(prof.backstory),
    arc: str(prof.arc),
    speechPattern: str(prof.speechPattern),
    vocabulary: str(prof.vocabulary),
    verbalTics: str(prof.verbalTics),
    sampleDialogue: str(prof.sampleDialogue),
    images: Array.isArray(prof.images) ? (prof.images ) : [],
    costumes: cleanCostumes(prof.costumes),
  };
  const v = prof.voice;
  if (v && typeof v === 'object') {
    const voice = {};
    const rec = v ;
    if (typeof rec.system === 'string' && rec.system) voice.system = rec.system;
    if (typeof rec.ai === 'string' && rec.ai) voice.ai = rec.ai;
    if (voice.system || voice.ai) fields.voice = voice;
  }
  return fields;
}


const BEAT_UNDO_MAX = 50;
const BEAT_SNAPSHOT_DEBOUNCE = 300; // ms — group rapid changes into one undo step

/** Push current beat state onto the undo stack (debounced unless forced). */
function _pushBeatSnapshot(get, force = false) {
  const s = get() ;
  if (s._beatIsUndoing) {
    useEditorStore.setState({ _beatIsUndoing: false } );
    return;
  }
  const now = Date.now();
  if (!force && now - s._beatSnapshotTime < BEAT_SNAPSHOT_DEBOUNCE) return;
  const stack = [...(s._beatUndoStack ), { beats: s.beats, beatColumns: s.beatColumns }];
  if (stack.length > BEAT_UNDO_MAX) stack.shift();
  useEditorStore.setState({ _beatUndoStack: stack, _beatRedoStack: [], _beatSnapshotTime: now, canBeatUndo: true, canBeatRedo: false } );
}

/** A script's character data — profiles, relationships, cast tags — as saved with it and held by the store. */


/**
 * The character data after `from` is renamed `to` (both canonical names).
 * Renaming onto a character who already has a profile merges the two: the
 * existing profile wins, empty fields are filled from the old one. Used by
 * the editor's rename and by a project's rename of saved scripts.
 */
export function renameCharacterData(data, from, to) {
  const rn = (n) => (characterKey(n) === from ? to : n);
  const source = data.characterProfiles.find((p) => p.name === from);
  const target = data.characterProfiles.find((p) => p.name === to);
  let characterProfiles = data.characterProfiles;
  if (source && target) {
    const merged = { ...target };
    for (const [k, v] of Object.entries(source) ) {
      if (k === 'name' || k === 'images' || k === 'voice' || k === 'costumes') continue;
      if (typeof v === 'string' && v && !merged[k]) (merged )[k] = v;
    }
    merged.images = [...target.images, ...source.images.filter((i) => !target.images.includes(i))];
    if (!target.voice && source.voice) merged.voice = source.voice;
    merged.costumes = mergeCostumes(target.costumes ?? [], source.costumes ?? []);
    characterProfiles = data.characterProfiles
      .filter((p) => p.name !== from)
      .map((p) => (p.name === to ? merged : p));
  } else if (source) {
    characterProfiles = data.characterProfiles.map((p) => (p.name === from ? { ...p, name: to } : p));
  }
  return {
    characterProfiles,
    characterRelationships: data.characterRelationships
      .map((r) => ({ ...r, characterA: rn(r.characterA), characterB: rn(r.characterB) }))
      .filter((r) => r.characterA !== r.characterB),
    tags: data.tags.map((t) => (t.categoryId === 'cast' && characterKey(t.name) === from ? { ...t, name: to } : t)),
  };
}

export const useEditorStore = create()(skipUnchanged((set, get) => ({
  activeElement: 'action',
  setActiveElement: (el) => set({ activeElement: el }),

  documentTitle: 'Untitled Screenplay',
  setDocumentTitle: (title) => {
    set({ documentTitle: title });
    // Update native window title on desktop so macOS Window menu shows file names
    import('../services/platform.js').then(({ isDesktopApp }) => {
      if (!isDesktopApp()) return;
      import('../desktop/bridge.js').then(() => {
        getDesktop().setWindowTitle({ title: title || '' }).catch(() => {});
      }).catch(() => {});
    });
  },
  pageCount: 1,
  setPageCount: (count) => set({ pageCount: count }),
  currentPage: 1,
  setCurrentPage: (page) => set({ currentPage: page }),

  includeTitlePageInOutput: _vs.includeTitlePageInOutput !== false,
  toggleIncludeTitlePageInOutput: () => set((s) => {
    const v = !s.includeTitlePageInOutput;
    saveViewState({ includeTitlePageInOutput: v });
    return { includeTitlePageInOutput: v };
  }),

  scenes: [],
  setScenes: (scenes) => { if (!sameItems(get().scenes, scenes, sameScene)) set({ scenes }); },
  navigatorHeadingFont: _vs.navigatorHeadingFont === 'script' ? 'script' : 'interface',
  setNavigatorHeadingFont: (font) => {
    saveViewState({ navigatorHeadingFont: font });
    set({ navigatorHeadingFont: font });
  },
  navigatorOpen: _vs.navigatorOpen ?? (
    !(typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) &&
    !(typeof window !== 'undefined' && window.matchMedia?.(DOCK_LAYOUT_MAX_COMPACT).matches)
  ),
  toggleNavigator: () => set((s) => {
    const v = !s.navigatorOpen;
    saveViewState({ navigatorOpen: v });
    return { navigatorOpen: v };
  }),

  indexCardsOpen: _vs.indexCardsOpen ?? false,
  toggleIndexCards: () => set((s) => {
    const v = !s.indexCardsOpen;
    saveViewState(v ? { indexCardsOpen: true, beatBoardOpen: false } : { indexCardsOpen: false });
    return v
      ? { indexCardsOpen: true, outlineOpen: false, beatBoardOpen: false, statisticsOpen: false, splitScreenOpen: false }
      : { indexCardsOpen: false };
  }),
  beatBoardOpen: _vs.beatBoardOpen ?? false,
  toggleBeatBoard: () => set((s) => {
    const v = !s.beatBoardOpen;
    saveViewState({ beatBoardOpen: v });
    // The full-width planning views replace one another; opening this one
    // closes the Outline and Statistics instead of hiding them.
    return v
      ? { beatBoardOpen: true, outlineOpen: false, statisticsOpen: false, splitScreenOpen: false }
      : { beatBoardOpen: false };
  }),
  storyMapOpen: _vs.storyMapOpen ?? false,
  toggleStoryMap: () => set((s) => {
    const v = !s.storyMapOpen;
    saveViewState({ storyMapOpen: v });
    return { storyMapOpen: v };
  }),
  storyMapUnits: _vs.storyMapUnits ?? 'pages',
  setStoryMapUnits: (units) => {
    saveViewState({ storyMapUnits: units });
    set({ storyMapUnits: units });
  },
  splitScreenOpen: false,
  splitScreenActivation: 0,
  toggleSplitScreen: () => set((s) => {
    const open = !s.splitScreenOpen;
    // The full-width views leave no editor to split.
    return open
      ? { splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1, statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false }
      : { splitScreenOpen: false };
  }),
  splitScreenMode: 'side-by-side',
  setSplitScreenMode: (mode) => set((s) => (s.splitScreenOpen && s.splitScreenMode === mode
    ? { splitScreenActivation: s.splitScreenActivation + 1 }
    : {
      splitScreenMode: mode, splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1,
      statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false,
    })),
  splitScreenPane: 'index-cards',
  setSplitScreenPane: (pane) => set((s) => (s.splitScreenOpen && s.splitScreenPane === pane
    ? { splitScreenActivation: s.splitScreenActivation + 1 }
    : {
      splitScreenPane: pane, splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1,
      statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false,
    })),
  outlineOpen: false,
  toggleOutline: () => set((s) => {
    const open = !s.outlineOpen;
    if (!open) return { outlineOpen: false };
    // Keep the saved Beat Board choice in step: the Outline takes the screen.
    saveViewState({ beatBoardOpen: false });
    return { outlineOpen: true, statisticsOpen: false, beatBoardOpen: false, storyTimelineOpen: false, splitScreenOpen: false };
  }),
  statisticsOpen: false,
  setStatisticsOpen: (open) => set((s) => {
    if (!open) return { statisticsOpen: false };
    // Statistics takes the screen like the Outline does, so the Beat Board
    // choice is saved as closed instead of opening again on the next reload.
    if (s.beatBoardOpen) saveViewState({ beatBoardOpen: false });
    return { statisticsOpen: true, outlineOpen: false, beatBoardOpen: false, splitScreenOpen: false };
  }),
  statisticsScrollTo: null,
  setStatisticsScrollTo: (id) => set({ statisticsScrollTo: id }),
  scriptNotesOpen: _vs.scriptNotesOpen ?? false,
  toggleScriptNotes: () => set((s) => {
    const v = !s.scriptNotesOpen;
    saveViewState({ scriptNotesOpen: v });
    return { scriptNotesOpen: v };
  }),
  notesActiveTab: _vs.notesActiveTab ?? 'general',
  setNotesActiveTab: (tab) => {
    saveViewState({ notesActiveTab: tab });
    set({ notesActiveTab: tab });
  },
  notesVisible: _vs.notesVisible ?? false,
  setNotesVisible: (v) => {
    saveViewState({ notesVisible: v });
    set({ notesVisible: v });
  },
  notesShowResolved: _vs.notesShowResolved ?? false,
  setNotesShowResolved: (v) => {
    saveViewState({ notesShowResolved: v });
    set({ notesShowResolved: v });
  },
  collabSelfName: null,
  collabPeerNames: [],
  // Awareness hands over a fresh list on every cursor move. Only a change of
  // who is here is worth a store update: every update re-snapshots the shared
  // metadata for collaboration sync.
  setCollabIdentity: (collabSelfName, collabPeerNames) => {
    const s = get();
    if (s.collabSelfName === collabSelfName
      && s.collabPeerNames.length === collabPeerNames.length
      && s.collabPeerNames.every((n, i) => n === collabPeerNames[i])) return;
    set({ collabSelfName, collabPeerNames });
  },

  updateSceneSynopsis: (id, synopsis) =>
    set((s) => ({
      scenes: s.scenes.map((sc) => (sc.id === id ? { ...sc, synopsis } : sc)),
    })),

  updateSceneColor: (id, color) =>
    set((s) => ({
      scenes: s.scenes.map((sc) => (sc.id === id ? { ...sc, color } : sc)),
    })),

  // Notes
  notes: [],
  // Every load path — a script, an import, a backup, a collaborator — comes
  // through here, so this is where thread data from outside is made safe.
  setNotes: (notes) => set({ notes: Array.isArray(notes) ? notes.map(normalizeNoteThread) : [] }),
  addNote: (note) => {
    const id = uuid();
    const author = note.author ?? currentNoteAuthor();
    set((s) => ({
      notes: [
        ...s.notes,
        {
          ...note,
          ...(author ? { author } : {}),
          id,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    return id;
  },
  updateNote: (id, updates) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
    })),
  deleteNote: (id) =>
    set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
  noteFilter: { elementType: null, contextLabel: null, color: null, noteId: null },
  setNoteFilter: (filter) => set((state) => {
    const focusScript = filter.noteId || filter.elementType || filter.contextLabel || filter.color;
    if (focusScript && state.notesActiveTab !== 'script') {
      saveViewState({ notesActiveTab: 'script' });
      return { noteFilter: filter, notesActiveTab: 'script' };
    }
    return { noteFilter: filter };
  }),

  // General notes
  generalNotes: [],
  setGeneralNotes: (generalNotes) => set({
    generalNotes: Array.isArray(generalNotes) ? generalNotes.map(normalizeNoteThread) : [],
  }),
  addGeneralNote: (note) => {
    const id = uuid();
    const author = note.author ?? currentNoteAuthor();
    set((s) => ({
      generalNotes: [
        ...s.generalNotes,
        { ...note, ...(author ? { author } : {}), id, createdAt: new Date().toISOString() },
      ],
    }));
    return id;
  },
  updateGeneralNote: (id, updates) =>
    set((s) => ({
      generalNotes: s.generalNotes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
    })),
  deleteGeneralNote: (id) =>
    set((s) => ({ generalNotes: s.generalNotes.filter((n) => n.id !== id) })),

  // Beats — undo/redo internals (not serialized)
  _beatUndoStack: [] ,
  _beatRedoStack: [] ,
  _beatSnapshotTime: 0,
  _beatIsUndoing: false,
  canBeatUndo: false,
  canBeatRedo: false,
  beatUndo: () =>
    set((s) => {
      const stack = s._beatUndoStack ;
      if (stack.length === 0) return {};
      const prev = stack[stack.length - 1];
      const redo = [...(s._beatRedoStack ), { beats: s.beats, beatColumns: s.beatColumns }];
      return {
        beats: prev.beats,
        beatColumns: prev.beatColumns,
        _beatUndoStack: stack.slice(0, -1),
        _beatRedoStack: redo,
        _beatIsUndoing: true,
        canBeatUndo: stack.length > 1,
        canBeatRedo: true,
      };
    }),
  beatRedo: () =>
    set((s) => {
      const stack = s._beatRedoStack ;
      if (stack.length === 0) return {};
      const next = stack[stack.length - 1];
      const undo = [...(s._beatUndoStack ), { beats: s.beats, beatColumns: s.beatColumns }];
      return {
        beats: next.beats,
        beatColumns: next.beatColumns,
        _beatUndoStack: undo,
        _beatRedoStack: stack.slice(0, -1),
        _beatIsUndoing: true,
        canBeatUndo: true,
        canBeatRedo: stack.length > 1,
      };
    }),

  // Beats
  plotlines: [],
  setPlotlines: (plotlines) => set({ plotlines: normalizePlotlines(plotlines) }),
  shootingSchedule: [],
  setShootingSchedule: (days) => set({ shootingSchedule: normalizeSchedule(days) }),
  addPlotline: () => {
    const p = newPlotline(get().plotlines);
    set((s) => ({ plotlines: [...s.plotlines, p] }));
    return p.id;
  },
  updatePlotline: (id, updates) =>
    set((s) => ({ plotlines: s.plotlines.map((p) => (p.id === id ? { ...p, ...updates } : p)) })),
  deletePlotline: (id) =>
    set((s) => ({
      plotlines: s.plotlines.filter((p) => p.id !== id),
      beats: s.beats.some((b) => b.plotlineIds?.includes(id))
        ? s.beats.map((b) => (b.plotlineIds?.includes(id) ? { ...b, plotlineIds: b.plotlineIds.filter((x) => x !== id) } : b))
        : s.beats,
    })),
  storyTimelineOpen: false,
  setStoryTimelineOpen: (open) => set(open
    ? { storyTimelineOpen: true, outlineOpen: false }
    : { storyTimelineOpen: false }),

  beatArrangeMode: 'auto',
  setBeatArrangeMode: (mode) => set({ beatArrangeMode: mode }),
  beatColumns: [],
  setBeatColumns: (columns) => set({ beatColumns: columns }),
  addBeatColumn: (title) => {
    const id = uuid();
    _pushBeatSnapshot(get);
    set((s) => {
      const maxPos = s.beatColumns.length > 0 ? Math.max(...s.beatColumns.map((c) => c.position)) : -1;
      return { beatColumns: [...s.beatColumns, { id, title, position: maxPos + 1, width: 0 }] };
    });
    return id;
  },
  updateBeatColumn: (id, updates) => {
    _pushBeatSnapshot(get);
    set((s) => ({
      beatColumns: s.beatColumns.map((c) => (c.id === id ? { ...c, ...updates } : c)),
    }));
  },
  deleteBeatColumn: (id) => {
    _pushBeatSnapshot(get, true);
    set((s) => ({
      beatColumns: s.beatColumns.filter((c) => c.id !== id),
      beats: s.beats.filter((b) => b.columnId !== id),
    }));
  },
  beats: [],
  setBeats: (beats) => {
    _pushBeatSnapshot(get);
    set({ beats });
  },
  addBeat: (title, columnId) => {
    _pushBeatSnapshot(get, true);
    set((s) => {
      const colBeats = s.beats.filter((b) => b.columnId === columnId);
      const maxPos = colBeats.length > 0 ? Math.max(...colBeats.map((b) => b.position)) : -1;
      return {
        beats: [
          ...s.beats,
          {
            id: uuid(),
            title,
            description: '',
            columnId,
            position: maxPos + 1,
            color: '',
            imageUrl: '',
            cardWidth: 0,
            cardHeight: 0,
            x: 0,
            y: 0,
            imageHeight: 0,
          },
        ],
      };
    });
  },
  updateBeat: (id, updates) => {
    _pushBeatSnapshot(get);
    set((s) => ({
      beats: s.beats.map((b) => (b.id === id ? { ...b, ...updates } : b)),
    }));
  },
  deleteBeat: (id) => {
    _pushBeatSnapshot(get, true);
    set((s) => ({ beats: s.beats.filter((b) => b.id !== id) }));
  },

  // Scene numbering
  sceneNumbersVisible: false,
  setSceneNumbersVisible: (v) => set({ sceneNumbersVisible: v }),
  sceneNumbersLocked: false,
  setSceneNumbersLocked: (v) => set({ sceneNumbersLocked: v }),
  elementNumbersVisible: true,
  setElementNumbersVisible: (v) => set({ elementNumbersVisible: v }),

  sceneHeadingSpaceBefore: null,
  setSceneHeadingSpaceBefore: (v) => set({ sceneHeadingSpaceBefore: v }),

  revisionMode: false,
  revisionColor: DEFAULT_REVISION_COLOR,
  revisionHistory: [],
  showRevisionColors: false,
  setRevisionMode: (on) => set((st) => ({
    revisionMode: on,
    revisionHistory: on ? withRevisionColor(st.revisionHistory, st.revisionColor) : st.revisionHistory,
  })),
  setRevisionColor: (color) => set((st) => ({
    revisionColor: color,
    revisionHistory: st.revisionMode ? withRevisionColor(st.revisionHistory, color) : st.revisionHistory,
  })),
  advanceRevisionColor: () => set((st) => {
    const color = nextRevisionColor(st.revisionColor);
    return { revisionMode: true, revisionColor: color, revisionHistory: withRevisionColor(st.revisionHistory, color) };
  }),
  setRevisionHistory: (h) => set({ revisionHistory: h }),
  setShowRevisionColors: (on) => set({ showRevisionColors: on }),
  revisionSettings: DEFAULT_REVISION_SETTINGS,
  setRevisionSettings: (patch) => set((st) => ({ revisionSettings: { ...st.revisionSettings, ...patch } })),
  scriptProfile: DEFAULT_SCRIPT_PROFILE,
  // Normalized on the way in, so a hand-edited or peer-written value can never
  // put a pacing this build does not know, or a duplicate genre, in the store.
  setScriptProfile: (profile) => set((st) => ({
    scriptProfile: normalizeScriptProfile({ ...st.scriptProfile, ...profile }),
  })),
  scriptProfileOpen: false,
  setScriptProfileOpen: (open) => set({ scriptProfileOpen: open }),
  pageLabels: null,
  setPageLabels: (labels) => set((st) => (
    st.pageLabels === labels || (st.pageLabels && labels && st.pageLabels.join('\u0000') === labels.join('\u0000'))
      ? st
      : { pageLabels: labels }
  )),
  resetRevisionState: () => set({
    revisionMode: false,
    revisionColor: DEFAULT_REVISION_COLOR,
    revisionHistory: [],
    showRevisionColors: false,
    revisionSettings: DEFAULT_REVISION_SETTINGS,
  }),

  characters: [],
  setCharacters: (names) => { if (!sameItems(get().characters, names)) set({ characters: names }); },
  addCharacter: (name) =>
    set((s) => ({
      characters: s.characters.includes(name.toUpperCase())
        ? s.characters
        : [...s.characters, name.toUpperCase()],
    })),
  characterProfiles: [],
  setCharacterProfiles: (profiles) => set({ characterProfiles: profiles }),
  upsertCharacterProfile: (name, updates) =>
    set((s) => {
      const upper = name.toUpperCase();
      const idx = s.characterProfiles.findIndex((p) => p.name === upper);
      if (idx >= 0) {
        const copy = [...s.characterProfiles];
        copy[idx] = { ...copy[idx], ...updates };
        return { characterProfiles: copy };
      }
      return {
        characterProfiles: [
          ...s.characterProfiles,
          {
            name: upper,
            description: '',
            color: '',
            highlighted: false,
            gender: '',
            age: '',
            role: '',
            backstory: '',
            arc: '',
            speechPattern: '',
            vocabulary: '',
            verbalTics: '',
            sampleDialogue: '',
            images: [],
            costumes: [],
            ...updates,
          },
        ],
      };
    }),
  deleteCharacterProfile: (name) =>
    set((s) => ({
      characterProfiles: s.characterProfiles.filter((p) => p.name !== name.toUpperCase()),
    })),
  renameCharacter: (oldName, newName) =>
    set((s) => {
      const from = characterKey(oldName);
      const to = characterKey(newName);
      if (!from || !to || from === to) return {};
      const rn = (n) => (characterKey(n) === from ? to : n);
      return {
        ...renameCharacterData(s, from, to),
        characters: Array.from(new Set(s.characters.map(rn))),
        selectedCharacter: s.selectedCharacter && characterKey(s.selectedCharacter) === from ? to : s.selectedCharacter,
      };
    }),
  characterRelationships: [],
  setCharacterRelationships: (rels) => set({ characterRelationships: rels }),
  upsertCharacterRelationship: (rel) =>
    set((s) => {
      const idx = s.characterRelationships.findIndex((r) => r.id === rel.id);
      if (idx >= 0) {
        const copy = [...s.characterRelationships];
        copy[idx] = { ...copy[idx], ...rel };
        return { characterRelationships: copy };
      }
      return { characterRelationships: [...s.characterRelationships, rel] };
    }),
  deleteCharacterRelationship: (id) =>
    set((s) => ({
      characterRelationships: s.characterRelationships.filter((r) => r.id !== id),
    })),
  characterProfilesOpen: _vs.characterProfilesOpen ?? false,
  toggleCharacterProfiles: () => set((s) => {
    const v = !s.characterProfilesOpen;
    saveViewState({ characterProfilesOpen: v });
    return { characterProfilesOpen: v };
  }),
  selectedCharacter: null,
  setSelectedCharacter: (name) => set({ selectedCharacter: name }),
  renamingCharacter: null,
  setRenamingCharacter: (name) => set({ renamingCharacter: name ? characterKey(name) || null : null }),
  bookmarkEditing: null,
  setBookmarkEditing: (v) => set({ bookmarkEditing: v }),

  // Production tags
  tagCategories: [...DEFAULT_TAG_CATEGORIES],
  setTagCategories: (cats) => set({ tagCategories: cats }),
  addTagCategory: (name, color) => {
    const id = uuid();
    set((s) => ({
      tagCategories: [...s.tagCategories, { id, name, color, isBuiltIn: false }],
    }));
    return id;
  },
  deleteTagCategory: (id) =>
    set((s) => ({
      tagCategories: s.tagCategories.filter((c) => c.id !== id),
      tags: s.tags.filter((t) => t.categoryId !== id),
    })),
  tags: [],
  setTags: (tags) => set({ tags }),
  addTag: (tag) => {
    const id = uuid();
    set((s) => ({
      tags: [...s.tags, { ...tag, name: tag.name || tag.text, id, createdAt: new Date().toISOString() }],
    }));
    return id;
  },
  updateTag: (id, updates) =>
    set((s) => ({
      tags: s.tags.map((t) => (t.id === id ? { ...t, ...updates } : t)),
    })),
  deleteTag: (id) =>
    set((s) => ({ tags: s.tags.filter((t) => t.id !== id) })),
  tagsVisible: _vs.tagsVisible ?? false,
  setTagsVisible: (v) => {
    saveViewState({ tagsVisible: v });
    set({ tagsVisible: v });
  },
  tagsPanelOpen: _vs.tagsPanelOpen ?? false,
  toggleTagsPanel: () => set((s) => {
    const v = !s.tagsPanelOpen;
    saveViewState({ tagsPanelOpen: v });
    return { tagsPanelOpen: v };
  }),
  locationDatabaseOpen: _vs.locationDatabaseOpen ?? false,
  dialogueTunerOpen: _vs.dialogueTunerOpen ?? false,
  openDialogueTuner: (character) => {
    saveViewState({ dialogueTunerOpen: true });
    set(character ? { dialogueTunerOpen: true, dialogueTunerCharacter: character } : { dialogueTunerOpen: true });
  },
  closeDialogueTuner: () => { saveViewState({ dialogueTunerOpen: false }); set({ dialogueTunerOpen: false }); },
  dialogueTunerCharacter: null,
  setDialogueTunerCharacter: (name) => set({ dialogueTunerCharacter: name }),
  toggleLocationDatabase: () => set((s) => {
    const v = !s.locationDatabaseOpen;
    saveViewState({ locationDatabaseOpen: v });
    return { locationDatabaseOpen: v };
  }),
  sceneDetailsOpen: _vs.sceneDetailsOpen ?? false,
  toggleSceneDetails: () => set((s) => {
    const v = !s.sceneDetailsOpen;
    saveViewState({ sceneDetailsOpen: v });
    return { sceneDetailsOpen: v };
  }),
  profileFocus: null,
  setProfileFocus: (focus) => set({ profileFocus: focus }),
  pendingTagSelection: null,
  setPendingTagSelection: (sel) => set({ pendingTagSelection: sel }),
  tagPanelTarget: null,
  setTagPanelTarget: (target) => set({ tagPanelTarget: target }),

  zoomLayout: currentZoomLayout(initialViewLayout),
  zoomLevel: savedZoom(_vs, currentZoomLayout(initialViewLayout)),
  setZoomLevel: (level) => {
    const clamped = Math.min(300, Math.max(50, level));
    const zoomLayout = currentZoomLayout(get().viewLayout);
    set({ zoomLevel: clamped, zoomLayout });
    saveViewState(zoomLayout === 'phone' ? { phoneZoomLevel: clamped } : zoomLayout === 'speed' ? { speedZoomLevel: clamped } : { zoomLevel: clamped });
  },
  viewLayout: initialViewLayout,
  setViewLayout: (layout) => {
    const key = currentPostureKey();
    if (key) saveViewState({ byPosture: savePostureChoice(loadViewState(), key, { viewLayout: layout }) });
    if (layout === get().viewLayout) return;
    // Each layout comes back at its own zoom: 100% in the phone view is
    // full-size text, while the same number in the page view is a whole
    // sheet the phone has to scroll sideways across.
    const saved = loadViewState();
    const zoomLayout = currentZoomLayout(layout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ viewLayout: layout, zoomLevel: zoom, zoomLayout });
    if (!key) saveViewState({ viewLayout: layout });
  },
  followDevice: (isPhone) => {
    if (currentPostureKey()) return;
    const saved = loadViewState();
    if (saved.viewLayout) return; // the writer's own choice outranks the device
    const layout = isPhone ? 'phone' : 'page';
    if (layout === get().viewLayout) return;
    // Not saved: it is still the device's default, and should keep following it.
    const zoomLayout = currentZoomLayout(layout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ viewLayout: layout, zoomLevel: zoom, zoomLayout });
  },
  followFoldPosture: () => {
    const key = currentPostureKey();
    if (!key) return;
    const saved = loadViewState();
    if (!saved.byPosture) saveViewState({ byPosture: migratePosturePreferences(saved) });
    const choices = postureChoices(saved, key);
    const zoomLayout = currentZoomLayout(choices.viewLayout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ ...choices, zoomLayout, ...(zoomLayout !== get().zoomLayout ? { zoomLevel: zoom } : {}) });
  },
  zoomPanelOpen: false,
  setZoomPanelOpen: (open) => set({ zoomPanelOpen: open }),

  fontFamily: 'Courier Prime',
  setFontFamily: (font) => set({ fontFamily: font }),
  fontSize: 12,
  setFontSize: (size) => set({ fontSize: Math.min(24, Math.max(8, size)) }),

  pageLayout: DEFAULT_PAGE_LAYOUT,
  setPageLayout: (layout) => set({ pageLayout: layout }),

  appearance: readAppearance(),
  setAppearance: (a) => {
    saveAppearance(a);
    applyAppearance(a);
    void applyNativeTheme(a);
    set({ appearance: a, theme: themeOf(a) });
  },
  theme: themeOf(readAppearance()),
  setTheme: (t) => get().setAppearance(t),

  toolbarMode: (_vs.toolbarMode ) ?? defaultToolbarMode(),
  setToolbarMode: (mode) => {
    set({ toolbarMode: mode });
    const key = currentPostureKey();
    saveViewState(key
      ? { byPosture: savePostureChoice(loadViewState(), key, { toolbarMode: mode }) }
      : { toolbarMode: mode });
  },
  toolbarLayout: normaliseToolbarLayout(_vs.toolbarLayout, _vs.toolbarItems),
  setToolbarLayout: (layout) => {
    set({ toolbarLayout: layout, toolbarPreset: 'custom' });
    saveViewState({ toolbarLayout: layout, toolbarPreset: 'custom' });
  },
  applyToolbarPreset: (preset) => {
    const found = findToolbarPreset(preset);
    if (!found) return;
    // The default preset is today's bars exactly, labels and sides included.
    const layout = found.id === 'default'
      ? defaultToolbarLayout()
      : { ...get().toolbarLayout, bars: { top: [...found.bars.top], bottom: [...found.bars.bottom] } };
    set({ toolbarLayout: layout, toolbarPreset: found.id });
    saveViewState({ toolbarLayout: layout, toolbarPreset: found.id });
  },
  // An unset preset means the writer has never arranged the bars.
  toolbarPreset: _vs.toolbarPreset ?? 'default',
  savedToolbarLayouts: normaliseSavedToolbarLayouts(_vs.toolbarLayouts),
  saveToolbarLayout: (label) => {
    const clean = label.trim().slice(0, 40);
    if (!clean) return null;
    const id = `toolbar-${uuid()}`;
    const current = get().toolbarLayout;
    const layouts = [...get().savedToolbarLayouts, { id, label: clean, ...structuredCloneSafe(current) }];
    set({ savedToolbarLayouts: layouts, toolbarPreset: id });
    saveViewState({ toolbarLayouts: layouts, toolbarPreset: id });
    return id;
  },
  applySavedToolbarLayout: (id) => {
    const saved = get().savedToolbarLayouts.find((entry) => entry.id === id);
    if (!saved) return;
    const layout = structuredCloneSafe({ version: saved.version, bars: saved.bars, options: saved.options, labels: saved.labels });
    set({ toolbarLayout: layout, toolbarPreset: id });
    saveViewState({ toolbarLayout: layout, toolbarPreset: id });
  },
  deleteSavedToolbarLayout: (id) => {
    const layouts = get().savedToolbarLayouts.filter((entry) => entry.id !== id);
    const preset = get().toolbarPreset === id ? 'custom' : get().toolbarPreset;
    set({ savedToolbarLayouts: layouts, toolbarPreset: preset });
    saveViewState({ toolbarLayouts: layouts, toolbarPreset: preset });
  },
  workspaceLayout: normaliseWorkspaceLayout(_vs.workspaceLayout),
  setWorkspaceLayout: (layout) => {
    set({ workspaceLayout: layout, workspacePreset: 'custom' });
    saveViewState({ workspaceLayout: layout, workspacePreset: 'custom' });
  },
  workspacePreset: _vs.workspacePreset ?? 'classic',
  applyWorkspacePreset: (id) => {
    const saved = get().savedWorkspaceLayouts.find((entry) => entry.id === id);
    const layout = isWorkspacePreset(id) ? workspacePreset(id) : saved ? structuredCloneSafe(saved.layout) : null;
    if (!layout) return;
    set({ workspaceLayout: layout, workspacePreset: id, dockActive: {} });
    saveViewState({ workspaceLayout: layout, workspacePreset: id });
  },
  savedWorkspaceLayouts: normaliseSavedWorkspaceLayouts(_vs.workspaceLayouts),
  saveWorkspaceLayout: (label) => {
    const clean = label.trim().slice(0, 40);
    if (!clean) return null;
    const id = `layout-${uuid()}`;
    const layouts = [...get().savedWorkspaceLayouts, { id, label: clean, layout: structuredCloneSafe(get().workspaceLayout) }];
    set({ savedWorkspaceLayouts: layouts, workspacePreset: id });
    saveViewState({ workspaceLayouts: layouts, workspacePreset: id });
    return id;
  },
  deleteSavedWorkspaceLayout: (id) => {
    const layouts = get().savedWorkspaceLayouts.filter((entry) => entry.id !== id);
    const preset = get().workspacePreset === id ? 'custom' : get().workspacePreset;
    set({ savedWorkspaceLayouts: layouts, workspacePreset: preset });
    saveViewState({ workspaceLayouts: layouts, workspacePreset: preset });
  },
  dockActive: {},
  setDockActive: (groupId, panel) => set((s) => (s.dockActive[groupId] === panel ? {} : { dockActive: { ...s.dockActive, [groupId]: panel } })),
  layoutDialog: null,
  setLayoutDialog: (tab) => set({ layoutDialog: tab }),
  focusMode: false,
  setFocusMode: (on) => set({ focusMode: on }),
  focusTypewriter: _vs.focusTypewriter ?? true,
  setFocusTypewriter: (on) => { set({ focusTypewriter: on }); saveViewState({ focusTypewriter: on }); },
  focusDim: _vs.focusDim === 'element' || _vs.focusDim === 'scene' ? _vs.focusDim : 'off',
  setFocusDim: (dim) => { set({ focusDim: dim }); saveViewState({ focusDim: dim }); },

  characterSortBy: (_vs.characterSortBy ) ?? 'importance',
  setCharacterSortBy: (sort) => { set({ characterSortBy: sort }); saveViewState({ characterSortBy: sort }); },

  navPanelWidth: 0,
  setNavPanelWidth: (w) => set({ navPanelWidth: w }),

  // Spell & grammar check are per-document, not global. Default off; when the
  // user enables them for a doc, the preference is saved alongside the
  // script content (_spellCheckEnabled / _grammarCheckEnabled) and restored
  // on next open.
  spellCheckEnabled: false,
  toggleSpellCheck: () => set((s) => ({ spellCheckEnabled: !s.spellCheckEnabled })),
  setSpellCheckEnabled: (v) => set({ spellCheckEnabled: v }),
  spellModalOpen: false,
  setSpellModalOpen: (open) => set({ spellModalOpen: open }),

  grammarCheckEnabled: false,
  toggleGrammarCheck: () => set((s) => ({ grammarCheckEnabled: !s.grammarCheckEnabled })),
  setGrammarCheckEnabled: (v) => set({ grammarCheckEnabled: v }),
  grammarModalOpen: false,
  setGrammarModalOpen: (open) => set({ grammarModalOpen: open }),
  grammarRulesPanelOpen: false,
  setGrammarRulesPanelOpen: (open) => set({ grammarRulesPanelOpen: open }),
  grammarRulesEnabled: (_vs.grammarRulesEnabled ) ?? {},
  setGrammarRuleEnabled: (ruleId, enabled) => set((s) => {
    const next = { ...s.grammarRulesEnabled, [ruleId]: enabled };
    saveViewState({ grammarRulesEnabled: next });
    return { grammarRulesEnabled: next };
  }),
  spellingSettings: { ...DEFAULT_SPELLING_SETTINGS, ...(_vs.spellingSettings ?? {}) },
  setSpellingSetting: (key, value) => set((s) => {
    const next = { ...s.spellingSettings, [key]: value };
    saveViewState({ spellingSettings: next });
    return { spellingSettings: next };
  }),
  customDictionaries: _initialDicts,
  createGlobalDictionary: (name) => set((s) => {
    const trimmed = name.trim();
    if (!trimmed || s.customDictionaries[trimmed]) return s;
    const next = { ...s.customDictionaries, [trimmed]: [] };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),
  renameGlobalDictionary: (oldName, newName) => set((s) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return s;
    if (!(oldName in s.customDictionaries)) return s;
    if (trimmed in s.customDictionaries) return s;
    const next = {};
    for (const [k, v] of Object.entries(s.customDictionaries)) {
      next[k === oldName ? trimmed : k] = v;
    }
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    // If the renamed dict was enabled for the current project, swap the name.
    const enabled = spellChecker.getEnabledGlobalDicts();
    if (enabled.includes(oldName)) {
      spellChecker.setEnabledGlobalDicts(enabled.map((n) => (n === oldName ? trimmed : n)));
    }
    return { customDictionaries: next };
  }),
  deleteGlobalDictionary: (name) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const next = { ...s.customDictionaries };
    delete next[name];
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    const enabled = spellChecker.getEnabledGlobalDicts();
    if (enabled.includes(name)) {
      spellChecker.setEnabledGlobalDicts(enabled.filter((n) => n !== name));
    }
    return { customDictionaries: next };
  }),
  setGlobalDictionaryWords: (name, words) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const cleaned = Array.from(new Set(words.map((w) => w.trim()).filter(Boolean))).sort();
    const next = { ...s.customDictionaries, [name]: cleaned };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),
  dictionaryLibraryOpen: false,
  setDictionaryLibraryOpen: (open) => set({ dictionaryLibraryOpen: open }),

  addTargets: _initialAddTargets,
  setAddTargets: (targets) => set(() => {
    // Always keep at least one target so "Add to Dictionary" has a destination.
    const next = targets.length > 0 ? [...new Set(targets)] : [PROJECT_DICT_TARGET];
    saveAddTargets(next);
    spellChecker.setAddTargets(next);
    return { addTargets: next };
  }),
  appendWordToGlobalDictionary: (name, word) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const trimmed = word.trim();
    if (!trimmed) return s;
    const current = s.customDictionaries[name];
    if (current.some((w) => w.toLowerCase() === trimmed.toLowerCase())) return s;
    const updated = Array.from(new Set([...current, trimmed])).sort();
    const next = { ...s.customDictionaries, [name]: updated };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),

  installedLanguages: loadInstalledLanguages(),
  installLanguage: async (code) => {
    const lang = findLanguage(code);
    if (!lang) return { ok: false, error: t('messages:dictionary.unknownLanguage', { code }) };
    const urls = urlsFor(lang);
    const ok = await spellChecker.loadLanguage(code, {
      affUrl: urls.aff,
      dicUrl: urls.dic,
      label: lang.label,
    });
    if (!ok) {
      return { ok: false, error: t('messages:dictionary.downloadFailed', { label: lang.label }) };
    }
    set((s) => {
      if (s.installedLanguages.includes(code)) return s;
      const next = [...s.installedLanguages, code];
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
    return { ok: true };
  },
  installLanguageFromUrls: async ({ code, label, affUrl, dicUrl }) => {
    const trimmedCode = code.trim();
    if (!trimmedCode) return { ok: false, error: t('messages:dictionary.codeRequired') };
    if (!affUrl.trim() || !dicUrl.trim()) {
      return { ok: false, error: t('messages:dictionary.urlsRequired') };
    }
    const ok = await spellChecker.loadLanguage(trimmedCode, {
      affUrl: affUrl.trim(),
      dicUrl: dicUrl.trim(),
      label: label.trim() || trimmedCode,
    });
    if (!ok) {
      return { ok: false, error: t('messages:dictionary.parseFailed') };
    }
    set((s) => {
      if (s.installedLanguages.includes(trimmedCode)) return s;
      const next = [...s.installedLanguages, trimmedCode];
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
    return { ok: true };
  },

  uninstallLanguage: async (code) => {
    await spellChecker.unloadLanguage(code);
    set((s) => {
      const next = s.installedLanguages.filter((c) => c !== code);
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
  },

  trackChangesEnabled: false,
  trackChangesLabel: '',
  setTrackChangesEnabled: (v) => set({ trackChangesEnabled: v }),
  setTrackChangesLabel: (v) => set({ trackChangesLabel: v }),
  compareVersionOpen: false,
  setCompareVersionOpen: (v) => set({ compareVersionOpen: v }),

  saveStatus: 'idle',
  saveError: null,
  setSaveStatus: (status, error = null) => set({ saveStatus: status, saveError: error }),

  searchOpen: false,
  setSearchOpen: (open) => set({ searchOpen: open }),
  goToPageOpen: false,
  setGoToPageOpen: (open) => set({ goToPageOpen: open }),
  titlePageEditorOpen: false,
  setTitlePageEditorOpen: (open) => set({ titlePageEditorOpen: open }),
  moresContdsOpen: false,
  setMoresContdsOpen: (open) => set({ moresContdsOpen: open }),
  footnoteDialogOpen: false,
  setFootnoteDialogOpen: (open) => set({ footnoteDialogOpen: open }),
  fontsDialogOpen: false,
  setFontsDialogOpen: (open) => set({ fontsDialogOpen: open }),
  headerFooterOpen: false,
  setHeaderFooterOpen: (open) => set({ headerFooterOpen: open }),
  imageInsertHandler: null,
  setImageInsertHandler: (fn) => set({ imageInsertHandler: fn }),
  openFileOpen: false,
  setOpenFileOpen: (open) => set({ openFileOpen: open }),
  saveAsOpen: false,
  setSaveAsOpen: (open) => set({ saveAsOpen: open }),
  pendingFormatPromptInProject: false,
  setPendingFormatPromptInProject: (v) => set({ pendingFormatPromptInProject: v }),
  pendingAppCommand: null,
  setPendingAppCommand: (command) => set({ pendingAppCommand: command }),
  foreignFormatNotice: null,
  setForeignFormatNotice: (v) => set({ foreignFormatNotice: v }),
  postSaveAction: null,
  setPostSaveAction: (action) => set({ postSaveAction: action }),
  sourceFidelity: null,
  importedSource: null,
  // Also drops documentOrigin. The two are mutually exclusive answers to
  // "where did this document come from" — an in-place file, an imported copy,
  // or a library script — and every path that swaps the open document already
  // goes through here. Without this an origin could outlive its document and
  // Save would write the *new* screenplay over the user's original file.
  setImportedSource: (src) => set({ importedSource: src, documentOrigin: null }),

  // Deliberately NOT persisted across launches, unlike most view state. A
  // restored origin without the document that belongs to it would point Save
  // at the user's real file while the editor held a blank "Untitled
  // Screenplay" — one keystroke away from overwriting their screenplay in
  // Dropbox with nothing. Re-opening the file from Files re-establishes it.
  documentOrigin: null,
  // A file just opened in place matches its file exactly, so it starts out
  // clean. Without the reset it inherited the previous document's status, and
  // an "unsaved" left over from that one would prompt about — or auto-save — a
  // file nobody had touched.
  setDocumentOrigin: (origin) =>
    set(origin ? { documentOrigin: origin, saveStatus: 'idle', saveError: null } : { documentOrigin: null }),
})));

/**
 * The named fields of the editor store, re-rendering the caller only when one
 * of them changes. Reading the store whole (`useEditorStore()`) re-renders on
 * any change at all — the save status on every autosave, the current page as
 * the caret crosses a break — which is what kept the menu bar and toolbar
 * rendering while the writer typed (#229).
 */
export function useEditorFields(...keys) {
  return useEditorStore(useShallow((s) => {
    const picked = {} ;
    for (const key of keys) picked[key] = s[key];
    return picked;
  }));
}
