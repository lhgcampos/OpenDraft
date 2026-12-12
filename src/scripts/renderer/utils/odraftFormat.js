import { prepareReviewSave, restoreReviewContent } from './reviewSave.js';

export const ODRAFT_VERSION = 2;


/** Build an .odraft JSON blob from script metadata and content. */
export function exportOdraft(
  meta,
  content,
  options = {},
) {
  return new Blob([serializeOdraft(meta, content, options)], {
    type: 'application/json',
  });
}

/** The .odraft JSON text. Separated from the Blob so callers that write to a
 *  file (backups) don't have to round-trip through Blob.text(). */
export function serializeOdraft(
  meta,
  content,
  options = {},
) {
  const data = {
    odraft_version: ODRAFT_VERSION,
    format: 'opendraft-script',
    exported_at: options.exportedAt || new Date().toISOString(),
    meta: {
      title: meta.title,
      author: meta.author,
      color: meta.color,
      page_count: meta.page_count,
      ...(options.projectId !== undefined ? { project_id: options.projectId } : {}),
      ...(options.scriptId !== undefined ? { script_id: options.scriptId } : {}),
      ...(options.projectTitle ? { project_title: options.projectTitle } : {}),
      ...(options.appVersion ? { app_version: options.appVersion } : {}),
      ...(options.backupKind ? { backup_kind: options.backupKind } : {}),
      ...(options.assetsOmitted ? { assets_omitted: true } : {}),
    },
    content: prepareReviewSave(content),
    ...(options.assets && options.assets.length > 0 ? { assets: options.assets } : {}),
  };
  return JSON.stringify(data, null, 2);
}

/** Download a script as an .odraft file. */
export async function downloadOdraft(
  meta,
  content,
  options = {},
) {
  const text = serializeOdraft(meta, content, options);
  const filename = `${meta.title || 'Untitled'}.odraft`;
  const { saveFile } = await import('./fileOps.js');
  await saveFile(text, filename, [{ name: 'OpenDraft', extensions: ['odraft'] }]);
}

/** Parse an .odraft JSON string back into meta + content. */
export function parseOdraft(jsonText) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid .odraft file: not valid JSON');
  }

  if (data.format !== 'opendraft-script') {
    throw new Error('Invalid .odraft file: unrecognized format');
  }
  if (typeof data.odraft_version !== 'number') {
    throw new Error('Invalid .odraft file: missing version');
  }
  if (data.odraft_version > ODRAFT_VERSION) {
    throw new Error(
      `This .odraft file was created by a newer version of OpenDraft (format v${data.odraft_version}). Update OpenDraft to open it.`,
    );
  }

  return {
    version: data.odraft_version,
    meta: {
      title: data.meta?.title || 'Untitled',
      author: data.meta?.author || '',
      color: data.meta?.color || '',
      page_count: data.meta?.page_count || 0,
      project_id: data.meta?.project_id ?? null,
      script_id: data.meta?.script_id ?? null,
      project_title: data.meta?.project_title,
      app_version: data.meta?.app_version,
      backup_kind: data.meta?.backup_kind,
      assets_omitted: data.meta?.assets_omitted === true,
    },
    content: restoreReviewContent(data.content || {}),
    assets: Array.isArray(data.assets) ? data.assets : [],
  };
}

/**
 * Parse an .odraft file, falling back to accepting a bare payload.
 *
 * Older builds wrote crash backups as the raw `buildSaveContent()` object with
 * no envelope, which `parseOdraft` rejects — meaning OpenDraft could not open
 * its own emergency backup. Any such file already on a user's disk is
 * recoverable here: if the JSON has no envelope but looks like a ProseMirror
 * document, treat the whole object as the content.
 */
export function parseOdraftLoose(jsonText) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid .odraft file: not valid JSON');
  }

  if (data?.format === 'opendraft-script') return parseOdraft(jsonText);

  if (data?.type === 'doc') {
    return {
      version: 0,
      // i18n-ignore stored document title default (data)
      meta: { title: 'Untitled', author: '', color: '', page_count: 0, project_id: null, script_id: null },
      content: restoreReviewContent(data),
      assets: [],
    };
  }

  throw new Error('Invalid .odraft file: unrecognized format');
}
