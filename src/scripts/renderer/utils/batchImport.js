import { extensionOf, importFormatLabel, isBinaryImportExtension, parseScreenplayImport } from './importScreenplay.js';
import { quotaKind } from '../services/api.js';


/** PDF and RTF keep only where each line sits, so the writer checks how they were read. */
export function needsReview(ext) {
  return ext === 'pdf' || ext === 'rtf';
}

/**
 * A file the writer decides on before it goes in: a PDF or RTF to check, or a
 * plain-text file found in a folder, which may as well be a README or notes as
 * a Fountain script.
 */
function waitsForWriter(ext, fromFolder) {
  return needsReview(ext) || (fromFolder && ext === 'txt');
}

/**
 * New queue items for picked files. A file already queued (same name and
 * size, not failed) is not added twice.
 */
export function batchItems(
  files,
  extensions,
  queued,
  newId,
  fromFolder = false,
) {
  const key = (name, size) => `${name}\u0000${size ?? -1}`;
  const seen = new Set(queued.filter((i) => i.status !== 'failed').map((i) => key(i.name, i.bytes?.byteLength)));
  const out = [];
  for (const file of files) {
    const k = key(file.name, file.bytes?.byteLength);
    if (seen.has(k)) continue;
    seen.add(k);
    const ext = extensionOf(file.name);
    const known = extensions.includes(ext);
    const importable = !!file.bytes && known;
    out.push({
      id: newId(),
      name: file.name,
      ext,
      format: known ? importFormatLabel(ext) : '',
      // A file that could not be read is listed with why, not dropped.
      status: file.error ? 'failed' : !importable ? 'skipped' : waitsForWriter(ext, fromFolder || !!file.fromFolder) ? 'review' : 'waiting',
      bytes: importable ? file.bytes : null,
      ...(file.error ? { error: file.error } : {}),
      notes: [],
    });
  }
  return out;
}

/**
 * One file chosen on its own goes straight in and opens, as Import always did:
 * the queue is for several. A PDF or RTF still shows its import preview.
 * Null when the file needs the queue to say what went wrong (it could not be
 * read, or is not a script).
 */
export function singleImport(files, extensions) {
  if (files.length !== 1) return null;
  const [item] = batchItems(files, extensions, [], () => 'single');
  return item && (item.status === 'waiting' || item.status === 'review') ? item : null;
}

/**
 * The queue with newly picked files added. A file that failed and is picked
 * again takes its failed row's place rather than being listed twice.
 */
export function addToQueue(queue, added) {
  const names = new Set(added.map((item) => item.name));
  return [...queue.filter((item) => !(item.status === 'failed' && names.has(item.name))), ...added];
}

/** The file as the importer reads it: bytes for an archive, text otherwise. */
export function importData(item) {
  if (!item.bytes) throw new Error(`${item.name} was not read`);
  return isBinaryImportExtension(item.ext) ? item.bytes : new TextDecoder('utf-8').decode(item.bytes);
}

/** A script's title when the file carries none: its name without the extension. */
export function fallbackTitle(name) {
  // i18n-ignore: stored as the script's title, as the single-file import names it
  return name.replace(/\.\w+$/, '') || 'Untitled';
}


/**
 * Import one item into the project. With `review`, a PDF or RTF opens the
 * import preview first; cancelling it rejects with ImportCancelledError.
 */
export async function importBatchItem(
  item,
  projectId,
  createScript,
  review,
) {
  // The script goes into the project, not into the open editor, so the file's
  // notes and beats must not overwrite the editor's.
  const imported = await parseScreenplayImport(item.name, importData(item), { hydrateStores: false, review });
  const response = await createScript(projectId, {
    title: imported.title || fallbackTitle(item.name),
    // The file's revisions, numbering and formatting travel with it.
    content: { ...(imported.doc ), ...(imported.metadata ?? {}) },
  });
  return { scriptId: response.meta.id, notes: imported.warnings };
}


export function batchCounts(items) {
  const count = (...statuses) => items.filter((i) => statuses.includes(i.status)).length;
  return {
    imported: count('imported'),
    failed: count('failed'),
    review: count('review'),
    pending: count('waiting', 'importing'),
    skipped: count('skipped'),
  };
}

/**
 * Why an item failed, in words for the writer, and whether the rest of the
 * queue should stop too. A full cloud (402: files or storage) refuses every
 * file after it the same way, so they are not sent; the client has already
 * shown its dialog, and the server's own sentence says which limit was reached.
 */
export function batchFailure(err) {
  const kind = quotaKind(err);
  if (kind) {
    const detail = ((err ).body )?.detail;
    return {
      message: typeof detail?.message === 'string' ? detail.message : (err ).message,
      // The account's file count or storage refuses every file after this one;
      // an upload-size limit refuses only this file.
      stopsQueue: kind !== 'upload',
    };
  }
  return { message: err instanceof Error ? err.message : String(err), stopsQueue: false };
}
