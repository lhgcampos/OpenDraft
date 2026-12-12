import { getDesktop } from '../desktop/bridge.js';
import { desktopBridge } from '../desktop/bridge.js';

/**
 * Which document each window has open (issue #63).
 *
 * With more than one window, the same screenplay can be opened twice — and two
 * editors auto-saving the same script take turns overwriting each other, so the
 * last one to tick wins and the other window's work is quietly gone. The writer
 * has no way to tell: both windows look right.
 *
 * So each window records what it is showing, and a window about to open a
 * document checks whether another one already has it.
 *
 * The record lives in localStorage, which every window of the app shares. It
 * cannot say whether the window that wrote an entry still exists — a crash
 * leaves its entry behind — so the list of open windows is asked of Tauri and
 * anything not in it is discarded.
 */
import { isNativeApp } from './platform.js';

const STORAGE_KEY = 'opendraft:open-documents';


/** This window's label, or null in a browser tab (where there is one window). */
export function currentWindowLabel() {
  try {
    const label = desktopBridge()?.label;
    return typeof label === 'string' && label.length > 0 ? label : null;
  } catch {
    return null;
  }
}

/**
 * A stable name for the document being edited, or null when there is nothing
 * worth guarding.
 *
 * Only documents that live somewhere are worth guarding: a stored script, or a
 * file being edited in place. An unsaved "Untitled Screenplay" exists solely in
 * its own window, so two of them cannot overwrite each other.
 */
export function documentKey(
  projectId,
  scriptId,
  originPath,
) {
  if (originPath) return `file:${originPath}`;
  if (scriptId) return `script:${projectId ?? 'none'}/${scriptId}`;
  return null;
}

function readEntries() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e) =>
        !!e && typeof e.window === 'string' && typeof e.key === 'string',
    );
  } catch (err) {
    console.warn('[windows] could not read the open-document list:', err);
    return [];
  }
}

function writeEntries(entries) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (err) {
    // Not worth failing an open over: the guard is a courtesy, the document
    // still opens.
    console.warn('[windows] could not record the open document:', err);
  }
}

/** Record what this window is showing. Pass null when it holds nothing. */
export function claimOpenDocument(key, title) {
  const label = currentWindowLabel();
  if (!label || label.startsWith('panel-')) return;

  const others = readEntries().filter((e) => e.window !== label);
  writeEntries(
    key ? [...others, { window: label, key, title, at: Date.now() }] : others,
  );
}

/** Give up this window's claim — on close, or when it moves on. */
export function releaseOpenDocument() {
  claimOpenDocument(null, '');
}

/**
 * The other window that already has this document open, if there is one.
 *
 * Entries for windows that no longer exist are dropped as they are found, so a
 * window that crashed mid-edit cannot block the document for good.
 */
export async function findWindowWithDocument(
  key,
) {
  const label = currentWindowLabel();
  if (!label || !isNativeApp()) return null;

  const entries = readEntries();
  const claims = entries.filter((e) => e.key === key && e.window !== label);
  if (claims.length === 0) return null;

  let live;
  try {

    live = await getDesktop().listEditorWindows();
  } catch (err) {
    // Without an authoritative list there is no way to tell a live claim from
    // a stale one, and blocking on a guess would be worse than not guarding.
    console.warn('[windows] could not list the open windows:', err);
    return null;
  }

  const liveLabels = new Set(live.filter(w => !w.label.startsWith('panel-')).map((w) => w.label));
  const stale = entries.some((e) => !liveLabels.has(e.window));
  if (stale) writeEntries(entries.filter((e) => liveLabels.has(e.window)));

  const claim = claims.find((c) => liveLabels.has(c.window));
  return claim ? { window: claim.window, title: claim.title } : null;
}

/** Documents an editor in this window is showing right now, by script key,
 * counted: during a route change the next editor can mount before the last
 * one unmounts. */
const showingHere = new Map();

/**
 * Record that an editor in this window is showing a script, until the returned
 * function is called (on unmount, or when it moves to another script). This,
 * not the project store's current script, is what "open here" means for a
 * background merge: the store keeps the last script after the writer goes back
 * to the project page, where no editor can autosave over a merge.
 */
export function markDocumentShowing(projectId, scriptId) {
  const key = documentKey(projectId ?? null, scriptId ?? null, null);
  if (!key) return () => {};
  showingHere.set(key, (showingHere.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (showingHere.get(key) ?? 1) - 1;
    if (left > 0) showingHere.set(key, left);
    else showingHere.delete(key);
  };
}

/**
 * Whether a script is open in an editor anywhere: in this window or in another
 * live window. A background merge must not write under an open editor, whose
 * next autosave would undo it.
 */
export async function scriptOpenAnywhere(projectId, scriptId) {
  const key = documentKey(projectId, scriptId, null);
  if (!key) return false;
  if (showingHere.has(key)) return true;
  try {
    return !!await findWindowWithDocument(key);
  } catch (err) {
    console.warn('[windows] could not check where a script is open:', err);
    return true; // unknown: treat as open, so nothing is written under it
  }
}

/**
 * Whether a script may be open in an editor, answered without waiting, for the
 * last moment before a background merge writes (inside its storage
 * transaction, where nothing can be awaited). Shown in this window, or claimed
 * by any other window: claims are not checked against the live windows here,
 * so a stale one only makes the merge wait for the writer, never write under
 * an editor. `scriptOpenAnywhere` is the full check made before the fetch.
 */
export function scriptShowingNow(projectId, scriptId) {
  const key = documentKey(projectId, scriptId, null);
  if (!key) return false;
  if (showingHere.has(key)) return true;
  const label = currentWindowLabel();
  return readEntries().some((entry) => entry.key === key && entry.window !== label);
}

/** Ask the backend to bring another window forward. */
export async function focusWindow(label) {

  await getDesktop().focusEditorWindow({ label });
}
