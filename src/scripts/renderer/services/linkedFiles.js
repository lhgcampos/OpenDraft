import { getDesktop } from '../desktop/bridge.js';
import { libraryBridge } from '../desktop/library.js';
import { simpleHash as hashText } from '../utils/contentHash.js';
import { externalScreenplay } from './externalSave.js';
import { saveDocumentInPlace } from '../utils/fileOps.js';
/**
 * Scripts saved to files the writer keeps on disk (issue #135).
 *
 * A writer who keeps everything on a RAID or network drive wants their scripts
 * *there*, not inside the app. The app maintains a local working copy and
 * links it to the destination the writer chooses.
 *
 *   - Any library script can be **linked** to a file. Every save writes the
 *     file as well as the library, which stays on local disk as the working
 *     copy — versions, notes, assets and the project list keep working.
 *   - A project can be linked to a **folder**: each of its scripts is linked to
 *     a file in it, new scripts get one, renames rename it, and files dropped
 *     into the folder join the project.
 *   - Opening a linked script checks the file first. A change made by
 *     something else (another machine, another app) is loaded — or, if the
 *     library also has changes the file has not received, the writer is asked
 *     which to keep. Nothing is ever overwritten silently.
 *   - A file write that fails — the drive went away — never fails the save.
 *     The library copy is safe, the link is marked pending, and it is retried.
 *
 * Desktop only: iOS and Android hand out per-file handles from their pickers,
 * not folder paths, and their single files are covered by Open from Files.
 *
 * The local storage layer (services/local-storage) calls the `after…` hooks
 * below, so every path that writes a script — editor saves, renames, version
 * restores, duplicates — reaches the file without each caller knowing.
 */
import { api } from './api.js';

import { isDesktopApp } from './platform.js';
import { useEditorStore } from '../stores/editorStore.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import { useLinkedFileStore, } from '../stores/linkedFileStore.js';
import {
  extensionOfPath, isLinkableExtension, normalizeLinkedFormat, formatForScript,
  linkedFileName, uniqueFileName, serializeContentForFormat, parseLinkedFileText, projectFolderName,

} from '../utils/linkedFileFormat.js';
import { SAVE_METADATA_KEYS } from '../utils/saveContent.js';
import { t } from '../i18n/index.js';
import { withTimeout as withTimeoutAfter, FILE_TIMEOUT_MS, timedOutMessage } from '../utils/withTimeout.js';

// ── Platform ────────────────────────────────────────────────────────────────

/** Whether scripts can be linked to files here. */
export function linkingSupported() {
  return isDesktopApp();
}

/** A slow or disconnected network share must not leave a save waiting forever. */
function withTimeout(p, label) {
  return withTimeoutAfter(p, FILE_TIMEOUT_MS, timedOutMessage(label));
}


function errorText(err) {
  return err instanceof Error ? err.message : String(err);
}

async function statPath(path) {
  return withTimeout(getDesktop().statDocumentPath({ path }), `Checking ${basenameOf(path)}`);
}

async function readText(path) {
  return withTimeout(getDesktop().readDocumentText({ path }), `Reading ${basenameOf(path)}`);
}

/**
 * Write a linked file. Another application's file that OpenDraft has not yet
 * written goes through the overwrite review (and is backed up); a new file, or
 * one that holds OpenDraft's own last save, is written straight away with no
 * backup — copying OpenDraft's own output on every save only fills the folder.
 */
async function writeTextAtomic(
  path,
  contents,
  warnings,
  state,
) {
  if (state.existingExternal && !state.ownWrite) {
    await saveDocumentInPlace(path, contents, { name: basenameOf(path), warnings });
  } else {
    await withTimeout(
      getDesktop().writeDocumentText({ path, contents, backup: !state.ownWrite }),
      `Saving ${basenameOf(path)}`,
    );
  }
}

// ── What OpenDraft itself last wrote ────────────────────────────────────────
//
// A link's synced hash is also set when OpenDraft only *reads* a file (a folder
// scan, or taking the file's version), so it cannot say whether the file on
// disk is OpenDraft's own output or a writer's original from another
// application. This per-device record of the hash of the text OpenDraft last
// wrote to each path can.

const OWN_WRITES_KEY = 'opendraft:linkedOwnWrites';

function readOwnWrites() {
  try {
    const raw = localStorage.getItem(OWN_WRITES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed ) : {};
  } catch (err) {
    console.warn('[linked-files] could not read the record of OpenDraft\'s own writes', err);
    return {};
  }
}

function rememberOwnWrite(path, hash) {
  try {
    localStorage.setItem(OWN_WRITES_KEY, JSON.stringify({ ...readOwnWrites(), [path]: hash }));
  } catch (err) {
    // Only costs a question on the next save of this file.
    console.warn('[linked-files] could not record OpenDraft\'s own write', err);
  }
}

/** The file on disk still holds exactly what OpenDraft last wrote to it. */
async function holdsOwnWrite(link, stat) {
  const own = readOwnWrites()[link.path];
  if (!own || own !== link.syncedHash || !stat.exists) return false;
  if (stat.modified_ms === link.syncedMtime) return true;
  return (await hashText(await readText(link.path))) === own;
}

async function listDir(path) {
  return withTimeout(getDesktop().listDocumentDirectory({ path, extension: null }), 'Reading the folder');
}

/** Open the file manager at a file or folder. */
export async function revealPath(path) {
  await getDesktop().revealDocumentPath({ path });
}

// ── Paths ───────────────────────────────────────────────────────────────────

function separatorFor(path) {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

export function joinPath(dir, name) {
  return `${dir.replace(/[/\\]+$/, '')}${separatorFor(dir)}${name}`;
}

export function basenameOf(path) {
  return path.split(/[/\\]/).filter(Boolean).pop() || path;
}

export function dirnameOf(path) {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return idx > 0 ? path.slice(0, idx) : path;
}

/** Folder names that say what is inside, not which film it is. */
const GENERIC_FOLDER_NAMES = new Set([
  'script', 'scripts', 'screenplay', 'screenplays', 'draft', 'drafts', 'writing',
]);

/**
 * A name for a project opened from a folder. A writer's scripts often live in
 * `MyFilm/scripts` (issue #135's own example), and a project called "scripts"
 * says nothing — so a generic folder name gives way to its parent's.
 */
export function projectNameForFolder(folder) {
  const parts = folder.split(/[/\\]/).filter(Boolean);
  const name = parts[parts.length - 1] ?? '';
  const parent = parts[parts.length - 2] ?? '';
  if (GENERIC_FOLDER_NAMES.has(name.toLowerCase()) && parent && !/^[A-Za-z]:$/.test(parent)) return parent;
  return name || 'Untitled Project';
}

/** Case-insensitive on Windows and macOS, where that is how the filesystem compares. */
export function samePath(a, b) {
  const norm = (p) => p.replace(/[/\\]+/g, '/').replace(/\/+$/, '');
  return norm(a).toLowerCase() === norm(b).toLowerCase();
}

function isInside(path, folder) {
  return samePath(dirnameOf(path), folder);
}


export async function getLink(scriptId) {
  if (!linkingSupported()) return null;
  return (await libraryBridge().libraryLinkList({ scriptId }))[0] ?? null;
}

export async function listProjectLinks(projectId) {
  if (!linkingSupported()) return [];
  return libraryBridge().libraryLinkList({ projectId });
}

/** The script linked to a file, if any, so opening the file can open the script. */
export async function findLinkByPath(path) {
  if (!linkingSupported()) return null;
  const links = await libraryBridge().libraryLinkList();
  return links.find((link) => samePath(link.path, path)) ?? null;
}

async function saveLink(link) {
  await libraryBridge().libraryLinkRecord({ link });
}

async function deleteLink(scriptId) {
  await libraryBridge().libraryLinkDelete({ scriptId });
  useLinkedFileStore.getState().setStatus(scriptId, null);
}

async function addIgnore(projectId, name) {
  await libraryBridge().libraryFolderIgnoreUpdate({ projectId, name });
}

async function removeIgnore(projectId, name) {
  await libraryBridge().libraryFolderIgnoreUpdate({ projectId, name, forget: true });
}

async function listIgnores(projectId) {
  return new Set(await libraryBridge().libraryFolderIgnores({ projectId }));
}

function publish(link, state) {
  useLinkedFileStore.getState().setStatus(link.scriptId, {
    path: link.path,
    state: state ?? (link.pending ? 'pending' : 'synced'),
    error: link.lastError || undefined,
  });
}

// ── Per-script serialisation ────────────────────────────────────────────────
// An auto-save and a metadata save can land on the same script within a few
// milliseconds. Two concurrent atomic writes share one temp file name, so they
// are queued per script instead.

const locks = new Map();

function withScriptLock(scriptId, fn) {
  const prev = locks.get(scriptId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(scriptId, next);
  next.finally(() => { if (locks.get(scriptId) === next) locks.delete(scriptId); }).catch(() => undefined);
  return next;
}

// ── Projects ────────────────────────────────────────────────────────────────

/** The folder a project is linked to, or null for a library-only project. */
export function projectFolder(project) {
  const path = project?.properties?.folder_path;
  return typeof path === 'string' && path.trim() ? path : null;
}

export function projectFileFormat(project) {
  return normalizeLinkedFormat(project?.properties?.file_format ?? useSettingsStore.getState().defaultFileFormat);
}

async function loadProject(projectId) {
  try {
    return await api.getProject(projectId);
  } catch (err) {
    console.warn('[linked-files] could not read project', projectId, err);
    return null;
  }
}

// ── Writing ─────────────────────────────────────────────────────────────────

function serializeFor(link, title, content, meta) {
  const s = useEditorStore.getState();
  return serializeContentForFormat(link.format, content, title, {
    font: { family: s.fontFamily, size: s.fontSize },
    meta,
  });
}


/**
 * Write a script's library content to its linked file.
 *
 * Never throws: the library save that triggered this already succeeded, and a
 * file that could not be written is recorded as pending and retried. Refuses
 * to overwrite a file that was changed by something else since OpenDraft last
 * wrote or read it unless `force` is set — that is the writer's work too, and
 * only they can say which copy wins.
 */
async function writeLinkedFile(
  link,
  title,
  content,
  options = {},
) {
  try {
    if (!options.force && link.syncedHash) {
      const stat = await statPath(link.path);
      if (stat.exists && stat.modified_ms !== link.syncedMtime) {
        const onDisk = await readText(link.path);
        if (await hashText(onDisk) !== link.syncedHash) {
          link.pending = true;
          link.lastError = 'The file was changed outside OpenDraft';
          await saveLink(link);
          publish(link, 'conflict');
          return 'conflict';
        }
      }
    }

    const text = serializeFor(link, title, content, options.meta);
    if (!options.force && await fileAlreadySays(link, title, text, options.meta)) {
      if (link.pending || link.lastError) {
        link.pending = false;
        link.lastError = '';
        await saveLink(link);
      }
      publish(link);
      return 'written';
    }
    // Another application's file that OpenDraft has never written is not
    // overwritten by a background save, which may not ask: the writer's Save
    // reviews it once. After that the file holds OpenDraft's own output and
    // saves go straight through.
    const before = externalScreenplay(link.path) ? await statPath(link.path) : null;
    const existingExternal = !!before?.exists;
    const ownWrite = existingExternal && await holdsOwnWrite(link, before);
    if (existingExternal && !ownWrite && !options.force && !options.reviewExternal) {
      link.pending = true;
      link.lastError = 'External format: use linked-file sync to review the overwrite, or save an .odraft working copy.';
      await saveLink(link);
      publish(link);
      return 'pending';
    }
    await writeTextAtomic(
      link.path,
      text,
      (content._sourceFidelity )?.warnings,
      { existingExternal, ownWrite },
    );
    const stat = await statPath(link.path);
    link.syncedHash = await hashText(text);
    rememberOwnWrite(link.path, link.syncedHash);
    link.syncedMtime = stat.modified_ms;
    link.pending = false;
    link.lastError = '';
    await saveLink(link);
    publish(link);
    return 'written';
  } catch (err) {
    console.error('[linked-files] could not write', link.path, err);
    link.pending = true;
    link.lastError = errorText(err);
    try { await saveLink(link); } catch (dbErr) { console.error('[linked-files] could not record the failure', dbErr); }
    publish(link);
    return 'pending';
  }
}

/**
 * Whether the file, as it is, already holds `text` — word for word, or once it
 * is read back and written out the way OpenDraft writes it.
 *
 * Opening a script stores the editor's normalised copy of it, and the first
 * save after that differs from what the import stored without the writer
 * having changed a thing. Rewriting the file then would reformat it in
 * OpenDraft's own style — a Fountain file gains a credit line and blank lines —
 * so merely opening a script would modify a file other apps, other machines
 * and version control are watching. Only a file still in step with the last
 * sync is compared; any failure here just lets the write go ahead.
 */
async function fileAlreadySays(
  link,
  title,
  text,
  meta,
) {
  try {
    if (!link.syncedHash) return false;
    const stat = await statPath(link.path);
    if (!stat.exists) return false;
    const onDisk = await readText(link.path);
    if (onDisk === text) return true;
    if (await hashText(onDisk) !== link.syncedHash) return false;
    const parsed = await parseLinkedFileText(basenameOf(link.path), onDisk);
    return serializeFor(link, title, parsed.content , meta) === text;
  } catch (err) {
    console.warn('[linked-files] could not compare with', link.path, err);
    return false;
  }
}

/** Write the script's current library copy to its file. */
async function writeFromLibrary(link, options = {}) {
  const script = await api.getScript(link.projectId, link.scriptId);
  return writeLinkedFile(link, script.meta.title, (script.content ?? {}) , {
    force: options.force,
    reviewExternal: options.reviewExternal,
    meta: script.meta,
  });
}

/** Explicit Save can review a pending external source; background retries cannot. */
export async function saveLinkedFileWithReview(projectId, scriptId) {
  return withScriptLock(scriptId, async () => {
    const link = await getLink(scriptId);
    if (!link || link.projectId !== projectId) return 'pending' ;
    return writeFromLibrary(link, { reviewExternal: true });
  });
}

/** Pick an unused path in `folder` for a script titled `title`. */
async function freePathIn(folder, title, format, exceptPath) {
  let names = new Set();
  try {
    names = new Set((await listDir(folder)).map((e) => e.name.toLowerCase()));
  } catch {
    // The folder may not exist yet; any name is free in that case.
  }
  // Names held by other scripts' links count as taken even before their files
  // exist — two new scripts with one title must not be given one file.
  const rows = await libraryBridge().libraryLinkList();
  for (const r of rows) if (isInside(r.path, folder)) names.add(basenameOf(r.path).toLowerCase());
  if (exceptPath) names.delete(basenameOf(exceptPath).toLowerCase());
  const name = uniqueFileName(linkedFileName(title, format), (c) => names.has(c.toLowerCase()));
  return joinPath(folder, name);
}

// ── Hooks called by the local storage layer ─────────────────────────────────

/**
 * A script was created. In a folder-linked project it gets a file of its own.
 */
export async function afterScriptCreated(
  projectId,
  script,
) {
  if (!linkingSupported()) return;
  try {
    const project = await loadProject(projectId);
    const folder = projectFolder(project);
    if (!folder) return;
    const content = script.content ?? {};
    const format = formatForScript(projectFileFormat(project), script.format, content);
    await withScriptLock(script.id, async () => {
      const path = await freePathIn(folder, script.title, format);
      const link = {
        scriptId: script.id, projectId, path, format,
        syncedHash: '', syncedMtime: 0, pending: true, lastError: '',
      };
      await saveLink(link);
      await writeLinkedFile(link, script.title, content);
    });
  } catch (err) {
    console.error('[linked-files] could not give the new script a file', err);
  }
}

/**
 * A script was saved. Renames its file when its title changed in a folder
 * project, and writes the file when anything it holds changed.
 */
export async function afterScriptSaved(
  projectId,
  scriptId,
  change,
) {
  if (!linkingSupported()) return;
  try {
    await withScriptLock(scriptId, async () => {
      const link = await getLink(scriptId);
      if (!link || link.projectId !== projectId) return;

      if (change.titleChanged) await renameForTitle(link, change.title);
      if (change.contentChanged || change.titleChanged) {
        await writeLinkedFile(link, change.title, change.content ?? {}, { meta: change.meta });
      }
    });
  } catch (err) {
    console.error('[linked-files] could not update the linked file', err);
  }
}

/** In a folder project the file is named after the script, so it follows a rename. */
async function renameForTitle(link, title) {
  const project = await loadProject(link.projectId);
  const folder = projectFolder(project);
  if (!folder || !isInside(link.path, folder)) return;
  const target = await freePathIn(folder, title, link.format, link.path);
  if (target === link.path) return;
  try {
    const stat = await statPath(link.path);
    if (stat.exists) await withTimeout(getDesktop().renameDocumentPath({ from: link.path, to: target }), 'Renaming the file');
    link.path = target;
    await saveLink(link);
    publish(link);
  } catch (err) {
    // Keep the old name rather than lose the link; the content still saves.
    console.warn('[linked-files] could not rename', link.path, 'to', target, err);
  }
}

/**
 * A script was deleted. The file stays — it is the writer's — but a file kept
 * in a linked folder is remembered so the next scan does not add it back.
 */
export async function afterScriptDeleted(projectId, scriptId) {
  if (!linkingSupported()) return;
  try {
    const link = await getLink(scriptId);
    if (!link) return;
    const folder = projectFolder(await loadProject(projectId));
    if (folder && isInside(link.path, folder)) {
      try {
        const stat = await statPath(link.path);
        if (stat.exists) await addIgnore(projectId, basenameOf(link.path));
      } catch {
        // Unreachable drive: remember it anyway, a re-import would be worse.
        await addIgnore(projectId, basenameOf(link.path));
      }
    }
    await deleteLink(scriptId);
  } catch (err) {
    console.error('[linked-files] could not clean up the link of a deleted script', err);
  }
}

/** A project was deleted. Its files stay on disk; only the links go. */
export async function afterProjectDeleted(scriptIds) {
  if (!linkingSupported()) return;
  for (const scriptId of scriptIds) useLinkedFileStore.getState().setStatus(scriptId, null);
}

/**
 * A version was restored, which replaces every script in the project. Each
 * linked file is brought up to date with it, links of scripts the version
 * does not have are dropped, and in a folder project a script that came back
 * gets a file again. The restore is something the writer chose, so files are
 * overwritten even if they were changed elsewhere.
 */
export async function afterVersionRestored(projectId) {
  if (!linkingSupported()) return;
  try {
    const scripts = await api.listScripts(projectId);
    const ids = new Set(scripts.map((s) => s.id));
    for (const link of await listProjectLinks(projectId)) {
      if (!ids.has(link.scriptId)) await deleteLink(link.scriptId);
    }
    const project = await loadProject(projectId);
    const folder = projectFolder(project);
    for (const s of scripts) {
      await withScriptLock(s.id, async () => {
        const link = await getLink(s.id);
        if (link) {
          await writeFromLibrary(link, { force: true });
        } else if (folder) {
          const full = await api.getScript(projectId, s.id);
          const content = (full.content ?? {}) ;
          const format = formatForScript(projectFileFormat(project), s.format, content);
          const fresh = {
            scriptId: s.id, projectId, path: await freePathIn(folder, s.title, format), format,
            syncedHash: '', syncedMtime: 0, pending: true, lastError: '',
          };
          await saveLink(fresh);
          await writeLinkedFile(fresh, s.title, content, { meta: full.meta });
        }
      });
    }
  } catch (err) {
    console.error('[linked-files] could not bring linked files up to date after a restore', err);
  }
}

// ── Opening a linked script ─────────────────────────────────────────────────


async function inspectFile(link) {
  try {
    const stat = await statPath(link.path);
    if (!stat.exists) return { kind: 'missing' };
    if (link.syncedHash && stat.modified_ms === link.syncedMtime) return { kind: 'same' };
    const text = await readText(link.path);
    const hash = await hashText(text);
    if (hash === link.syncedHash) {
      // Touched but not changed (a sync client, a backup tool). Remember the
      // new time so the file is not re-read on every open.
      link.syncedMtime = stat.modified_ms;
      await saveLink(link);
      return { kind: 'same' };
    }
    return { kind: 'changed', text, hash, mtime: stat.modified_ms };
  } catch (err) {
    return { kind: 'unreachable', error: errorText(err) };
  }
}

/**
 * The file's content, with every piece of OpenDraft state it does not carry
 * taken from the library's copy instead.
 */
export function mergeKeptMetadata(
  fromFile,
  library,
) {
  const merged = { ...fromFile };
  for (const key of SAVE_METADATA_KEYS) {
    if (merged[key] === undefined && library[key] !== undefined) merged[key] = library[key];
  }
  return merged;
}

/** Today's date and time as `2026-10-07 1432`, for naming preserved copies. */
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;
}

/**
 * Save the file's version next to it before OpenDraft's replaces it. In a
 * folder project the copy is picked up as a script of its own on the next
 * scan, which is where the writer will look for it. Null when it could not
 * be written — the caller still proceeds, as the writer chose.
 */
async function preserveFileVersion(link, text) {
  try {
    const dir = dirnameOf(link.path);
    const base = basenameOf(link.path);
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    const names = new Set((await listDir(dir)).map((e) => e.name.toLowerCase()));
    const name = uniqueFileName(`${stem} (changed outside OpenDraft ${stamp()})${ext}`, (c) => names.has(c.toLowerCase()));
    const path = joinPath(dir, name);
    // A name no file has yet: nothing to review or back up.
    await writeTextAtomic(path, text, undefined, { existingExternal: false, ownWrite: false });
    return path;
  } catch (err) {
    console.error('[linked-files] could not keep a copy of the file before overwriting it', err);
    return null;
  }
}

/** Check the project in, so the library's version stays in Version History. */
async function preserveLibraryVersion(link) {
  try {
    await api.checkin(link.projectId, `Before loading ${basenameOf(link.path)}, changed outside OpenDraft`);
  } catch (err) {
    console.error('[linked-files] could not record a version before loading the file', err);
  }
}

/** Replace the library copy with the file's, without writing the file back. */
async function loadFileIntoLibrary(link, text, hash, mtime) {
  const parsed = await parseLinkedFileText(basenameOf(link.path), text);
  // A .fountain or .fdx file has nowhere to keep notes, tags, beats or
  // character profiles, so reading one back must not wipe them from the
  // library: whatever the file does not say, the library's copy keeps.
  let current = {};
  try {
    current = ((await api.getScript(link.projectId, link.scriptId)).content ?? {}) ;
  } catch (err) {
    console.warn('[linked-files] could not read the library copy to keep its notes', err);
  }
  const content = mergeKeptMetadata(parsed.content, current);
  await api.saveScript(link.projectId, link.scriptId, {
    content,
    allowEmptyBody: true,
    skipFileSync: true,
  });
  link.syncedHash = hash;
  link.syncedMtime = mtime;
  link.pending = false;
  link.lastError = '';
  await saveLink(link);
  publish(link);
}

/**
 * Bring the library copy and the file into agreement before a script opens.
 *
 * `hasUnsavedEdits` is for a script already on screen (a focus re-check): edits
 * only the editor holds count as library changes the file does not have.
 */
export async function syncScriptWithFile(
  projectId,
  scriptId,
  options


 = {},
) {
  if (!linkingSupported()) return { kind: 'none' };
  try {
    return await withScriptLock(scriptId, async () => {
      const link = await getLink(scriptId);
      if (!link || link.projectId !== projectId) return { kind: 'none' } ;

      const check = await inspectFile(link);
      switch (check.kind) {
        case 'same':
          if (link.pending) await writeFromLibrary(link);
          else publish(link);
          return { kind: 'synced', path: link.path } ;
        case 'missing':
          link.pending = true;
          await saveLink(link);
          publish(link, 'missing');
          return { kind: 'missing', path: link.path } ;
        case 'unreachable':
          link.lastError = check.error;
          publish(link, 'missing');
          return { kind: 'unreachable', path: link.path, error: check.error } ;
        case 'changed': {
          const libraryChanged = link.pending || options.hasUnsavedEdits === true;
          if (libraryChanged) {
            const choice = await useLinkedFileStore.getState().askConflict(
              options.scriptTitle || basenameOf(link.path), link.path,
            );
            // Whichever version wins, what is on screen is part of
            // OpenDraft's: into the library with it first.
            let unsavedStored = true;
            try {
              await options.saveUnsavedEdits?.();
            } catch (err) {
              unsavedStored = false;
              console.error('[linked-files] could not store the unsaved edits', err);
            }
            if (choice === 'library') {
              // The file's version is somebody's work too: keep it beside the
              // file before overwriting it.
              const preservedAs = await preserveFileVersion(link, check.text);
              await writeFromLibrary(link, { force: true });
              return { kind: 'kept-library', path: link.path, preservedAs, unsavedStored } ;
            }
            // The library's version, likewise, goes into Version History
            // before the file's replaces it.
            await preserveLibraryVersion(link);
          }
          await loadFileIntoLibrary(link, check.text, check.hash, check.mtime);
          return { kind: 'loaded-from-file', path: link.path } ;
        }
      }
    });
  } catch (err) {
    console.error('[linked-files] could not check the linked file', err);
    return { kind: 'unreachable', path: '', error: errorText(err) };
  }
}

// ── Linking and unlinking ───────────────────────────────────────────────────

/**
 * Link a script to `path` and write its current library copy there. Any file
 * already at that path is replaced — the writer picked it in a save dialog,
 * which has already asked them about that.
 */
export async function linkScriptToFile(projectId, scriptId, path) {
  const ext = extensionOfPath(path);
  if (!isLinkableExtension(ext)) {
    throw new Error(t('messages:linkedFiles.unsupportedExtension', { ext: ext || t('messages:linkedFiles.noExtension') }));
  }
  return withScriptLock(scriptId, async () => {
    const link = {
      scriptId, projectId, path, format: ext,
      syncedHash: '', syncedMtime: 0, pending: true, lastError: '',
    };
    await saveLink(link);
    // The file it was linked from, if any, belongs to the folder's ignore list
    // no more than it did before; the new one should not be ignored.
    await removeIgnore(projectId, basenameOf(path));
    return writeFromLibrary(link, { force: true });
  });
}

/** Stop saving a script to its file. The file stays where it is. */
export async function unlinkScript(scriptId) {
  const link = await getLink(scriptId);
  if (!link) return;
  const folder = projectFolder(await loadProject(link.projectId));
  // A file left in a linked folder would be picked straight back up by the next scan.
  if (folder && isInside(link.path, folder)) await addIgnore(link.projectId, basenameOf(link.path));
  await deleteLink(scriptId);
}

/** Delete a script's linked file from disk (the writer asked for it). */
export async function deleteLinkedFile(scriptId) {
  const link = await getLink(scriptId);
  if (!link) return;
  const stat = await statPath(link.path);
  if (stat.exists) await withTimeout(getDesktop().deleteDocumentFile({ path: link.path }), 'Deleting the file');
  await deleteLink(scriptId);
}

/** Write every pending link. Returns how many still could not be written. */
export async function retryPendingWrites() {
  if (!linkingSupported()) return 0;
  let rows;
  try {
    rows = await libraryBridge().libraryLinkList({ pending: true });
  } catch (err) {
    console.warn('[linked-files] could not list pending writes', err);
    return 0;
  }
  let failed = 0;
  for (const row of rows) {
    const outcome = await withScriptLock(row.scriptId, async () => {
      const link = await getLink(row.scriptId);
      if (!link || !link.pending) return 'written' ;
      try {
        const stat = await statPath(dirnameOf(link.path));
        // The folder itself is gone or offline: nothing to do until it returns.
        if (!stat.exists) return 'pending' ;
      } catch {
        return 'pending' ;
      }
      return writeFromLibrary(link);
    }).catch(() => 'pending' );
    if (outcome !== 'written') failed += 1;
  }
  return failed;
}

// ── Folder projects ─────────────────────────────────────────────────────────

/** Where a new project named `name` goes when the writer has set a default folder. */
export function defaultFolderFor(name) {
  const root = useSettingsStore.getState().defaultProjectFolder;
  if (!linkingSupported() || !root) return null;
  return joinPath(root, projectFolderName(name));
}


/**
 * Link a project to a folder: every script gets a file there, and the files
 * already in it join the project. Used for new projects, for "Save to Folder"
 * on an existing one, and for Open Folder as Project.
 */
export async function attachProjectFolder(
  projectId,
  folder,
  format,
) {
  await withTimeout(getDesktop().ensureDocumentDirectory({ path: folder }), 'Creating the folder');
  const probe = await withTimeout(
    getDesktop().probeDocumentDirectory({ path: folder }),
    'Checking the folder',
  );
  if (!probe.exists || !probe.writable) {
    throw new Error(probe.error
      ? t('messages:linkedFiles.cannotWriteReason', { folder, reason: probe.error })
      : t('messages:linkedFiles.cannotWrite', { folder }));
  }

  const project = await api.getProject(projectId);
  await api.updateProject(projectId, {
    properties: { ...project.properties, folder_path: folder, file_format: format },
  });

  // Scripts the project already has, written out first so the scan below
  // sees their files as taken rather than importing them a second time.
  const scripts = await api.listScripts(projectId);
  for (const s of scripts) {
    await withScriptLock(s.id, async () => {
      const existing = await getLink(s.id);
      if (existing && isInside(existing.path, folder)) return;
      const full = await api.getScript(projectId, s.id);
      const content = (full.content ?? {}) ;
      const scriptFormat = formatForScript(format, s.format, content);
      const link = {
        scriptId: s.id, projectId, path: await freePathIn(folder, s.title, scriptFormat), format: scriptFormat,
        syncedHash: '', syncedMtime: 0, pending: true, lastError: '',
      };
      await saveLink(link);
      await writeLinkedFile(link, s.title, content, { meta: full.meta, force: true });
    });
  }
  return scanProjectFolder(projectId);
}

/**
 * Add the folder's files that are not in the project yet, and report linked
 * files that are no longer there. Called whenever a folder project is opened.
 */
export async function scanProjectFolder(projectId) {
  const result = { added: 0, missing: 0, failed: [] };
  if (!linkingSupported()) return result;
  const project = await loadProject(projectId);
  const folder = projectFolder(project);
  if (!folder) return result;

  const entries = await listDir(folder);
  const links = await listProjectLinks(projectId);
  const linked = new Set(links.map((l) => basenameOf(l.path).toLowerCase()));
  const ignored = await listIgnores(projectId);
  const present = new Set(entries.map((e) => e.name.toLowerCase()));

  for (const l of links) {
    if (isInside(l.path, folder) && !present.has(basenameOf(l.path).toLowerCase())) {
      result.missing += 1;
      publish(l, 'missing');
    }
  }

  for (const entry of entries) {
    const key = entry.name.toLowerCase();
    if (entry.is_dir || entry.name.startsWith('.') || linked.has(key) || ignored.has(key)) continue;
    const ext = extensionOfPath(entry.name);
    if (!isLinkableExtension(ext)) continue;
    // Another project may already keep this file; two projects writing one file
    // would overwrite each other.
    if (await findLinkByPath(entry.path)) continue;
    try {
      const text = await readText(entry.path);
      const parsed = await parseLinkedFileText(entry.name, text);
      const title = parsed.title || entry.name.replace(/\.[^.]+$/, '') || 'Untitled';
      const created = await api.createScript(projectId, {
        title,
        content: parsed.content,
        format: parsed.scriptFormat,
        skipFileSync: true,
      });
      const link = {
        scriptId: created.meta.id, projectId, path: entry.path, format: ext,
        syncedHash: await hashText(text), syncedMtime: entry.modified_ms, pending: false, lastError: '',
      };
      await saveLink(link);
      publish(link);
      result.added += 1;
    } catch (err) {
      console.warn('[linked-files] could not add', entry.path, err);
      result.failed.push(entry.name);
    }
  }
  return result;
}

/** Create a project and link it to `folder`, adding whatever files are already there. */
export async function createProjectInFolder(
  name,
  folder,
  format,
) {
  const project = await api.createProject(name);
  try {
    const scan = await attachProjectFolder(project.id, folder, format);
    return { project: await api.getProject(project.id), scan };
  } catch (err) {
    // A project the writer did not get, sitting in their list, would be a
    // confusing leftover of a failure — remove it and report the failure.
    try { await api.deleteProject(project.id); } catch { /* best-effort */ }
    throw err;
  }
}

/**
 * Stop keeping a project in its folder. The files stay where they are; the
 * library keeps the scripts.
 */
export async function detachProjectFolder(projectId) {
  const project = await api.getProject(projectId);
  const folder = projectFolder(project);
  if (folder) {
    for (const l of await listProjectLinks(projectId)) {
      if (isInside(l.path, folder)) await deleteLink(l.scriptId);
    }
  }
  await libraryBridge().libraryFolderIgnoreUpdate({ projectId });
  await api.updateProject(projectId, {
    properties: { ...project.properties, folder_path: '', file_format: project.properties.file_format },
  });
}

/**
 * Move a folder project's files to another folder. Each script is written to
 * the new folder first; its old file is deleted only once the new one is safe.
 */
export async function moveProjectFolder(projectId, newFolder) {
  const project = await api.getProject(projectId);
  const oldFolder = projectFolder(project);
  if (!oldFolder) throw new Error(t('messages:linkedFiles.notInFolder'));
  if (samePath(oldFolder, newFolder)) return { moved: 0, failed: [] };

  await withTimeout(getDesktop().ensureDocumentDirectory({ path: newFolder }), 'Creating the folder');
  const failed = [];
  let moved = 0;
  for (const l of await listProjectLinks(projectId)) {
    if (!isInside(l.path, oldFolder)) continue;
    await withScriptLock(l.scriptId, async () => {
      const oldPath = l.path;
      const link = { ...l, path: await freePathIn(newFolder, basenameOf(oldPath).replace(/\.[^.]+$/, ''), l.format) };
      const outcome = await writeFromLibrary(link, { force: true });
      if (outcome !== 'written') {
        failed.push(basenameOf(oldPath));
        // Keep the link on the old file, which still holds the script.
        await saveLink({ ...l, pending: true, lastError: link.lastError });
        return;
      }
      moved += 1;
      try {
        const stat = await statPath(oldPath);
        if (stat.exists) await withTimeout(getDesktop().deleteDocumentFile({ path: oldPath }), 'Removing the old file');
      } catch (err) {
        console.warn('[linked-files] moved, but could not remove the old file', oldPath, err);
      }
    });
  }
  await libraryBridge().libraryFolderIgnoreUpdate({ projectId });
  await api.updateProject(projectId, { properties: { ...project.properties, folder_path: newFolder } });
  return { moved, failed };
}

/** Change the format new scripts in a folder project are written in. */
export async function setProjectFileFormat(projectId, format) {
  const project = await api.getProject(projectId);
  return api.updateProject(projectId, { properties: { ...project.properties, file_format: format } });
}

/** Ask for a folder. Null when the writer cancelled. */
export async function pickFolder(title, defaultPath) {
  const { open } = await import('../desktop/dialogs.js');
  const picked = await open({ directory: true, multiple: false, title, defaultPath });
  return typeof picked === 'string' ? picked : null;
}
