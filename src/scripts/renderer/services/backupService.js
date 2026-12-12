/** Backup snapshots in the writer’s chosen desktop folder. */
import { getDesktop } from '../desktop/bridge.js';
import { isDesktopApp } from './platform.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import {
  buildBackupFilename, buildProjectFolderName, parseBackupFilename, selectForPruning,

} from '../utils/backupNaming.js';
import {
  serializeOdraft, parseOdraft, parseOdraftLoose,

} from '../utils/odraftFormat.js';
import { collectAssetRefs, packAssets, packScratchAssets } from './snapshotAssets.js';
import { collectScratchIds } from '../utils/scratchRefs.js';

import { t } from '../i18n/index.js';

/** A slow or disconnected network share must not leave a promise pending forever. */
const WRITE_TIMEOUT_MS = 10_000;


export const backupsSupported = isDesktopApp;
export const supportsRevealBackup = isDesktopApp;

/** True when snapshots can actually be written right now. */
export function backupsAvailable() {
  if (!backupsSupported()) return false;
  return Boolean(useSettingsStore.getState().backupFolder);
}

function joinPath(dir, name) {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return `${dir.replace(/[/\\]+$/, '')}${sep}${name}`;
}

/**
 * Every `.odraft` under the backup folder: the project subfolders, plus the
 * root itself for snapshots written before backups were grouped by project.
 *
 * Descends exactly one level. The folder belongs to the user, who may well have
 * a deep tree of their own in there, and walking it on every listing would cost
 * far more than it finds.
 */
async function collectSnapshotFiles(
  root,
) {
  const top = await getDesktop().listDocumentDirectory({
    path: root,
    extension: null,
  });

  const out = [];
  for (const e of top) {
    if (!e.is_dir) {
      if (/\.odraft$/i.test(e.name)) out.push({ ...e, project: '' });
      continue;
    }
    try {
      const inner = await getDesktop().listDocumentDirectory({
        path: e.path,
        extension: 'odraft',
      });
      for (const f of inner) {
        if (!f.is_dir) out.push({ ...f, project: e.name });
      }
    } catch (err) {
      // An unreadable subfolder must not make the rest of the backups vanish.
      console.warn('[backup] could not read', e.path, err);
    }
  }
  return out;
}

/** The backup folder's contents, in the one shape the rest of this file uses. */
async function listBackupFiles() {
  const folder = useSettingsStore.getState().backupFolder;
  if (!folder || !backupsSupported()) return [];
  const entries = await collectSnapshotFiles(folder);
  return entries.map((e) => ({
    name: e.name, path: e.path, project: e.project,
    sizeBytes: e.size, modifiedMs: e.modified_ms,
  }));
}

/** Write one file into `<backup folder>/<project>/<filename>`. */
async function writeBackupFile(
  folder,
  project,
  filename,
  contents,
) {
  if (!backupsSupported()) throw new Error(t('messages:backup.notInBrowser'));
  const targetDir = joinPath(folder, project);
  await getDesktop().ensureDocumentDirectory({ path: targetDir });
  const path = joinPath(targetDir, filename);
  await withTimeout(
    getDesktop().writeDocumentText({ path, contents }),
    WRITE_TIMEOUT_MS,
    'Writing the backup',
  );
  return path;
}

function withTimeout(p, ms, label) {
  return Promise.race([
    p,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out`)), ms),
    ),
  ]);
}


/**
 * Write one snapshot, then prune old ones.
 *
 * The write is atomic (temp file + rename on desktop, an atomic replace through
 * the file coordinator on iOS) because a snapshot truncated by a crash or a
 * yanked drive is worse than no snapshot. Pruning is fire-and-forget: failing
 * to delete an old file never deserves the user's attention, and must not fail
 * the backup that just succeeded.
 */
export async function writeSnapshot(opts) {
  const { backupFolder, backupIncludeImages, backupRetentionCount } = useSettingsStore.getState();
  if (!backupsSupported()) throw new Error(t('messages:backup.onlyInApp'));
  if (!backupFolder) throw new Error(t('messages:backup.noFolder'));

  // One folder per project inside the chosen folder, so a writer with a dozen
  // projects can find the right script in Finder without reading filenames.
  const projectFolder = buildProjectFolderName(opts.projectTitle);

  // Images live in one of two places: a project's asset store once the script
  // has been saved into one, and the scratch store before that. A backup used to
  // pack only the first, which was harmless while project-less documents carried
  // their images inline — and would now silently drop every picture from a
  // backup of an unsaved screenplay, which is exactly the document with no other
  // copy anywhere.
  let assets = [];
  let assetsOmitted = false;
  const projectRefs = collectAssetRefs(opts.content);
  const scratchIds = collectScratchIds(opts.content);
  if (backupIncludeImages) {
    if (opts.projectId && projectRefs.length > 0) {
      const packed = await packAssets(opts.projectId, projectRefs);
      assets = packed.assets;
      assetsOmitted = packed.truncated;
    } else if (projectRefs.length > 0) {
      // References into a project we cannot read from — nothing to pack.
      assetsOmitted = true;
    }
    if (scratchIds.size > 0) {
      const packed = await packScratchAssets(opts.content);
      assets = assets.concat(packed.assets);
      assetsOmitted = assetsOmitted || packed.truncated;
    }
  } else {
    assetsOmitted = projectRefs.length > 0 || scratchIds.size > 0;
  }

  const meta = {
    id: opts.scriptId || '', title: opts.title, author: '', format: 'json',
    created_at: '', updated_at: '', page_count: 0,
    size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
  } ;

  const text = serializeOdraft(meta, opts.content, {
    assets,
    assetsOmitted,
    backupKind: opts.kind ,
    projectId: opts.projectId ?? null,
    scriptId: opts.scriptId ?? null,
    projectTitle: opts.projectTitle,
  });

  const filename = buildBackupFilename({
    title: opts.title,
    scriptId: opts.scriptId,
    date: opts.now || new Date(),
    kind: opts.kind,
  });

  const path = await writeBackupFile(backupFolder, projectFolder, filename, text);

  void pruneSnapshots(backupRetentionCount).catch((err) =>
    console.warn('[backup] prune failed', err),
  );

  return { path, filename, bytes: text.length, assetsOmitted };
}

/** Every .odraft in the backup folder and its project folders, newest first. */
export async function listSnapshots() {
  if (!backupsAvailable()) return [];

  const entries = await listBackupFiles();

  const out = [];
  for (const e of entries) {
    const parsed = parseBackupFilename(e.name);
    if (parsed) {
      out.push({
        path: e.path, name: e.name, title: parsed.title, scriptKey: parsed.scriptKey,
        date: parsed.timestamp, kind: parsed.kind, sizeBytes: e.sizeBytes, project: e.project,
      });
    } else {
      // An .odraft the user put here themselves (an export, a copy). Listed so
      // it can be recovered, tagged 'external' so it is never pruned.
      out.push({
        path: e.path, name: e.name, title: e.name.replace(/\.odraft$/i, ''),
        scriptKey: 'external',
        date: new Date(e.modifiedMs || 0), kind: 'external', sizeBytes: e.sizeBytes,
        project: e.project,
      });
    }
  }
  out.sort((a, b) => b.date.getTime() - a.date.getTime());
  return out;
}

/**
 * Delete automatic snapshots beyond the retention limit.
 * Returns how many were removed.
 */
export async function pruneSnapshots(keep) {
  const state = useSettingsStore.getState();
  const limit = keep ?? state.backupRetentionCount;
  if (!backupsAvailable() || limit <= 0) return 0;

  const entries = await listBackupFiles();

  // Only files this module's naming scheme recognizes are candidates — a user
  // who points the setting at their Documents folder can never lose anything.
  const parsed = [];
  for (const e of entries) {
    const p = parseBackupFilename(e.name);
    if (p) parsed.push({ ...p, path: e.path });
  }

  const doomed = selectForPruning(parsed, limit) ;
  let removed = 0;
  for (const f of doomed) {
    try {
      await deleteSnapshot(f.path);
      removed++;
    } catch (err) {
      console.warn('[backup] could not delete', f.path, err);
    }
  }
  return removed;
}

/** Read and parse one snapshot. Accepts legacy envelope-less backups. */
export async function readSnapshot(path) {
  const text = await getDesktop().readDocumentText({ path });
  try {
    return parseOdraft(text);
  } catch {
    // Older builds wrote crash backups with no envelope; recover them anyway.
    return parseOdraftLoose(text);
  }
}

export async function deleteSnapshot(path) {
  await getDesktop().deleteDocumentFile({ path });
}

export async function revealSnapshot(path) {
  if (!supportsRevealBackup()) {
    throw new Error(t('messages:backup.revealDesktopOnly'));
  }
  await getDesktop().revealDocumentPath({ path });
}


export async function probeBackupFolder(handle) {
  const result = await getDesktop().probeDocumentDirectory({ path: handle });
  return { ...result, error: result.error ?? null };
}


/** Choose the desktop backup folder. */
export async function pickBackupFolder(current) {
  if (!backupsSupported()) throw new Error(t('messages:backup.chooseFolderBrowser'));
  const { open } = await import('../desktop/dialogs.js');
  const picked = await open({ directory: true, multiple: false, defaultPath: current || undefined });
  if (typeof picked !== 'string' || !picked) return null;
  return { handle: picked, label: picked };
}
