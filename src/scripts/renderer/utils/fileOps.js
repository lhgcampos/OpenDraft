/** Native document operations. */
import { getDesktop } from '../desktop/bridge.js';
import {
  guardedExternalSave, externalScreenplay, ExternalSaveCancelled,
  recordOwnWrite, ownWriteTime, forgetOwnWrite,
} from '../services/externalSave.js';
import { isNativeApp } from '../services/platform.js';
import { t } from '../i18n/index.js';
import { withTimeout, FILE_TIMEOUT_MS, timedOutMessage } from './withTimeout.js';
import { fileFormat, withFileDiagnostics, } from '../services/fileDiagnostics.js';


/** Copy the binary file payload into an ArrayBuffer for importers. */
export function binaryCommandBytes(data, command = 'document:read') {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    const view = data ;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer;
  }
  if (Array.isArray(data)) return new Uint8Array(data ).buffer;
  // Only a broken build of the command gets here; callers show their own
  // message for a failed read.
  throw new Error(`${command} returned ${data === null ? 'null' : typeof data}, not bytes`);
}

/** Read a file authorized by the desktop host. */
export async function readBinaryPath(path) {
  return binaryCommandBytes(await getDesktop().readDocument({ path }));
}

// ── Save ────────────────────────────────────────────────────────────────────

/** Save a file with the native Save As dialog. */
export async function saveFile(
  data,
  defaultFilename,
  filters,
  options = {},
) {
  const context = {
    operation: 'export', format: fileFormat(defaultFilename),
    stage: 'dialog',
  };
  return withFileDiagnostics(context, () => saveDesktopFile(data, defaultFilename, filters, options, context));
}

async function saveDesktopFile(
  data,
  defaultFilename,
  filters,
  options,
  context,
) {
  const { save } = await import('../desktop/dialogs.js');

  const path = await save({ defaultPath: defaultFilename, filters });
  if (!path) return false;
  if (options.preserveOriginal) {
    context.stage = 'validation';
    context.command = 'document:sameFile';
    if (await getDesktop().isSameDocumentFile({ first: options.preserveOriginal, second: path })) {
      throw new Error(t('messages:file.chooseDifferent'));
    }
  }

  // The save dialog has already asked whether to replace an existing file, so
  // there is no second question here. Another application's file is still
  // backed up beside it before it is replaced (the commands' default).
  forgetOwnWrite(path);
  context.stage = 'native-write';
  context.format = fileFormat(path);
  if (typeof data === 'string') {
    context.command = 'document:writeText';
    await getDesktop().writeDocumentText({ path, contents: data });
  } else {
    context.command = 'document:write';
    await getDesktop().writeDocument({ path, contents: data });
  }
  return true;
}

// ── Open (text) ─────────────────────────────────────────────────────────────

/** Open a text file using the native picker. */
export async function openTextFile(
  filters,
) {
  const { open } = await import('../desktop/dialogs.js');

  const selected = await open({ multiple: false, filters });
  if (!selected) return null;

  const path = selected ;
  const content = await getDesktop().readDocumentText({ path });
  const name = path.split(/[/\\]/).pop() || 'file';
  return { name, content };
}

// ── Open (text or binary, chosen by extension) ──────────────────────────────


function extensionOf(name) {
  const match = /\.([^.\\/]+)$/.exec(name);
  return match ? match[1].toLowerCase() : '';
}

/**
 * Open a file whose reading mode depends on its extension.
 *
 * Screenplay import accepts both plain-text formats (.fountain, .fdx) and
 * archives (.fadein), but which one the user picks isn't known until the
 * dialog closes — so the read mode has to be decided from the chosen name.
 */
export async function openTextOrBinaryFile(
  filters,
  binaryExtensions,
) {
  const isBinary = (name) => binaryExtensions.includes(extensionOf(name));

  const { open } = await import('../desktop/dialogs.js');

  const selected = await open({ multiple: false, filters });
  if (!selected) return null;

  const path = selected ;
  const name = path.split(/[/\\]/).pop() || 'file';
  if (isBinary(name)) {
    return { name, text: null, bytes: await readBinaryPath(path) };
  }
  const text = await getDesktop().readDocumentText({ path });
  return { name, text, bytes: null };
}

// ── Open (several screenplay files) ─────────────────────────────────────────


/** Hidden files and folders a folder carries (.DS_Store, .git, ~$ lock files) are not the writer's. */
export const isHiddenName = (name) => name.startsWith('.') || name.startsWith('~$');

/** Read each file on its own, so one that cannot be read is listed as failed rather than losing the rest. */
async function readPicked(
  name,
  wanted,
  read,
) {
  if (!wanted) return { name, bytes: null };
  try {
    return { name, bytes: await read() };
  } catch (err) {
    console.error('[import] could not read', name, err);
    return { name, bytes: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Pick several screenplay files, or every file in a folder, for a batch import.
 * Files of `extensions` are read as bytes; any other file in a folder is
 * listed unread, so the writer sees it was skipped. A folder is read one level
 * deep, without hidden files or folders. Empty when cancelled.
 */
export async function pickImportFiles(extensions, folder) {
  const wanted = (name) => extensions.includes(extensionOf(name));

  const { open } = await import('../desktop/dialogs.js');
  let paths;
  if (folder) {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir !== 'string') return [];
    const entries = await withTimeout(
      getDesktop().listDocumentDirectory({ path: dir, extension: null }),
      FILE_TIMEOUT_MS, timedOutMessage(dir),
    );
    paths = entries.filter((e) => !e.is_dir && !isHiddenName(e.name)).map((e) => e.path).sort();
  } else {
    const selected = await open({ multiple: true, filters: [{ name: 'Screenplay', extensions }] });
    if (!selected) return [];
    paths = Array.isArray(selected) ? selected : [selected ];
  }
  const out = [];
  for (const path of paths) {
    const name = path.split(/[/\\]/).pop() || 'file';
    out.push(await readPicked(name, wanted(name), () =>
      withTimeout(readBinaryPath(path), FILE_TIMEOUT_MS, timedOutMessage(name))));
  }
  return out;
}

// ── Open (font files) ───────────────────────────────────────────────────────


/** The font containers a writer can install. */
export const FONT_FILE_EXTENSIONS = ['ttf', 'otf', 'ttc', 'woff', 'woff2'];

/** Pick one or more font files to install. */
export async function pickFontFiles() {
  const { open } = await import('../desktop/dialogs.js');
  const selected = await open({
    multiple: true,
    filters: [{ name: 'Fonts', extensions: FONT_FILE_EXTENSIONS }],
  });
  if (!selected) return [];
  const paths = Array.isArray(selected) ? selected : [selected ];
  const out = [];
  for (const path of paths) {
    const name = path.split(/[/\\]/).pop() || 'font';
    out.push({ name, bytes: await readBinaryPath(path) });
  }
  return out;
}

// ── Open in place ───────────────────────────────────────────────────────────

/** A document attached to its original path and authorized for in-place saves. */


/** The screenplay formats available in the native dialog. */
const SCREENPLAY_IN_PLACE_FILTERS = [
  { name: 'Screenplay', extensions: ['odraft', 'fdx', 'fountain', 'fadein', 'osf', 'txt'] },
];

/** True where {@link openDocumentInPlace} can be used — everywhere but the web. */
export function supportsOpenInPlace() {
  return isNativeApp();
}

/**
 * Present the platform's document picker and open the chosen file in place.
 *
 * The chosen file is validated before it is read: `editable` lists what the
 * caller can write back, `binary` says which of those are containers rather
 * than text. Throws with a user-facing message when a supported file could not
 * be read — a provider like Dropbox may be offline, or the document may have
 * been moved since.
 */
export async function openDocumentInPlace(
  editable,
  binary = [],
) {
  const picked = await pickInPlaceDocument();
  if (!picked) return { status: 'cancelled' };

  const extension = extensionOf(picked.name);
  if (!editable.includes(extension)) {
    return { status: 'unsupported', name: picked.name, extension };
  }

  const document = await readInPlaceDocument(picked, binary.includes(extension));
  return { status: 'opened', document };
}


/** The picker, per platform. Returns null when the writer cancelled. */
async function pickInPlaceDocument() {
  // Desktop: the path is the handle, and the native dialog can filter by
  // extension properly, so an unsupported file is hard to pick in the first
  // place — the check still runs, for a path typed by hand.
  const { open } = await import('../desktop/dialogs.js');
  const selected = await open({ multiple: false, filters: SCREENPLAY_IN_PLACE_FILTERS });
  if (!selected) return null;
  const path = selected ;
  return { name: path.split(/[/\\]/).pop() || 'Untitled', bookmark: path };

}

/** Read a picked file, as bytes for the archive formats and text otherwise. */
async function readInPlaceDocument(
  picked,
  asBytes,
) {

  if (asBytes) {
    return {
      name: picked.name,
      text: null,
      bytes: await readBinaryPath(picked.bookmark),
      bookmark: picked.bookmark,
    };
  }
  const text = await getDesktop().readDocumentText({ path: picked.bookmark });
  return { name: picked.name, text, bytes: null, bookmark: picked.bookmark };
}

/**
 * Write text back over the document the user opened.
 *
 * Throws with a user-facing message on failure. Callers must treat that as
 * "not saved" and keep the editor dirty — silently swallowing it would tell
 * the writer their work is safe on a file that never received it.
 */
export async function saveDocumentInPlace(
  bookmark,
  contents,
  options


 = {},
) {

  const native = getDesktop();
  const name = options.name ?? bookmark;
  const external = externalScreenplay(name);
  // Back up another application's file before replacing it, except when it
  // already holds OpenDraft's own last save from this session.
  let backup = true;
  if (external && !options.approved) {
    if (await holdsOwnLastWrite(bookmark)) {
      backup = false;
    } else {
      if (options.background) throw new ExternalSaveCancelled();
      return guardedExternalSave({ name, warnings: options.warnings, contents,
        write: () => saveDocumentInPlace(bookmark, contents, { ...options, approved: true }),
        saveCopy: () => saveFile(contents, name.split(/[\\/]/).pop().replace(/(\.[^.]+)$/, '-copy$1'), undefined, { preserveOriginal: bookmark }),
      });
    }
  }
  const path = bookmark;
  const context = {
    operation: 'save-in-place', format: fileFormat(name), stage: 'native-write',
    command: typeof contents === 'string' ? 'document:writeText' : 'document:write',
  };
  await withFileDiagnostics(context, () => typeof contents === 'string'
    ? native.writeDocumentText({ path, contents, backup })
    : native.writeDocument({ path, contents, backup }));
  if (external) {
    try {
      const stat = await getDesktop().statDocumentPath({ path: bookmark });
      if (stat.exists) recordOwnWrite(bookmark, stat.modified_ms);
      else forgetOwnWrite(bookmark);
    } catch (err) {
      // Without the time, the next save cannot tell OpenDraft's output from a
      // change made elsewhere, so it asks again — the safe direction.
      console.warn('[save in place] could not read back the saved file\'s time:', err);
      forgetOwnWrite(bookmark);
    }
  }
}

/** Compare the file's modification time with OpenDraft's last save. */
async function holdsOwnLastWrite(bookmark) {
  const recorded = ownWriteTime(bookmark);
  if (recorded === undefined) return false;
  try {
    const stat = await getDesktop().statDocumentPath({ path: bookmark });
    return stat.exists && stat.modified_ms === recorded;
  } catch (err) {
    console.warn('[save in place] could not check whether the file changed since the last save:', err);
    return false;
  }
}

// ── Open (binary) ───────────────────────────────────────────────────────────

/** Open a binary file using the native picker. */
export async function openBinaryFile(
  filters,
) {
  const { open } = await import('../desktop/dialogs.js');

  const selected = await open({ multiple: false, filters });
  if (!selected) return null;

  const path = selected ;
  const name = path.split(/[/\\]/).pop() || 'file';
  return { name, content: await readBinaryPath(path) };
}

/** Exposed as pickFile by the plugin host. */
export const openFileBytes = openBinaryFile;
