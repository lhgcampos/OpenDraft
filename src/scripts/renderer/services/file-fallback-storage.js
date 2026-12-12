import { uuid } from '../utils/uuid.js';
import { prepareReviewSave } from '../utils/reviewSave.js';
/**
 * File-backed fallback storage for the desktop app when the desktop project library is unavailable.
 *
 * Layout:
 *   localStorage  → opendraft:file-fallback:index
 *                   { projects, scripts (metadata only), assets (metadata only),
 *                     templates }
 *   $APPDATA/file-fallback/
 *     scripts/<scriptId>.json     ← script content blob
 *     assets/<projectId>/<id>.<ext>  ← raw asset bytes
 *
 * This avoids the 5–10 MB localStorage cap that the original fallback ran into
 * on Windows: the index is tiny (a few KB even with hundreds of scripts) and
 * all bulk content lives on disk.
 *
 * The interface mirrors `local-storage.ts` and `fallback-storage.ts` so it can
 * be swapped in via `Object.assign(api, ...)` without touching call sites.
 */

import {
  mkdir,
  writeFile,
  writeTextFile,
  readFile,
  readTextFile,
  remove,
  exists,
} from '../desktop/files.js';
import { convertFileSrc } from '../desktop/bridge.js';
import { appDataDir } from '../desktop/paths.js';


import { normalizeFormat } from '../utils/scriptFormat.js';
import { browserLocationStore, createLocationApi, forgetBrowserLocations } from './localLocations.js';

const INDEX_KEY = 'opendraft:file-fallback:index';
const LEGACY_FALLBACK_KEY = 'opendraft:fallback';
const ROOT_DIR = 'file-fallback';
const SCRIPTS_DIR = `${ROOT_DIR}/scripts`;
const ASSETS_DIR = `${ROOT_DIR}/assets`;

// ── Types ────────────────────────────────────────────────────────────────────


// ── Helpers ──────────────────────────────────────────────────────────────────

function now() {
  return new Date().toISOString();
}

const EMPTY_PROPS = {
  genre: '', logline: '', synopsis: '', author: '', contact: '',
  copyright: '', draft: '', language: 'en', format: 'screenplay',
  production_company: '', director: '', producer: '', status: '',
  target_length: '', notes: '',
  wga_registration: '', wga_registration_date: '',
  copyright_registration: '', copyright_year: '',
  agent_name: '', agent_contact: '',
  manager_name: '', manager_contact: '', comparables: '', bio: '',
  submissions: [],
};

function emptyIndex() {
  return { projects: {}, scripts: {}, assets: {}, templates: {} };
}

function loadIndex() {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Defensive: tolerate older index versions that lacked some fields.
      return {
        projects: parsed.projects || {},
        scripts: parsed.scripts || {},
        assets: parsed.assets || {},
        templates: parsed.templates || {},
      };
    }
  } catch (e) {
    console.error('File fallback: corrupt index, starting fresh', e);
  }
  return emptyIndex();
}

function saveIndex(index) {
  // The index is tiny (metadata only, no content), so localStorage quota
  // shouldn't fire here in practice.  Still propagate failures so the editor
  // sees them and can show "Save failed" instead of silently losing data.
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch (e) {
    console.error('File fallback: failed to write index', e);
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Index write failed: ${msg}`);
  }
}

function scriptPath(scriptId) {
  return `${SCRIPTS_DIR}/${scriptId}.json`;
}

function assetPath(projectId, filename) {
  return `${ASSETS_DIR}/${projectId}/${filename}`;
}

async function ensureDir(path) {
  if (!(await exists(path, { relativeToLibrary: true }))) {
    await mkdir(path, { relativeToLibrary: true, recursive: true });
  }
}

async function readScriptContent(scriptId) {
  const path = scriptPath(scriptId);
  if (!(await exists(path, { relativeToLibrary: true }))) return null;
  try {
    const text = await readTextFile(path, { relativeToLibrary: true });
    if (!text) return null;
    return JSON.parse(text);
  } catch (e) {
    console.error(`File fallback: failed to read ${path}`, e);
    throw new Error(
      `Could not read script file (${scriptId}): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

async function writeScriptContent(scriptId, content) {
  const path = scriptPath(scriptId);
  const text = content == null ? '' : JSON.stringify(content);
  try {
    await ensureDir(SCRIPTS_DIR);
    await writeTextFile(path, text, { relativeToLibrary: true });
    return new Blob([text]).size;
  } catch (e) {
    console.error(`File fallback: failed to write ${path}`, e);
    throw new Error(
      `Could not write script file (${scriptId}): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

async function deleteScriptFile(scriptId) {
  const path = scriptPath(scriptId);
  try {
    if (await exists(path, { relativeToLibrary: true })) {
      await remove(path, { relativeToLibrary: true });
    }
  } catch (e) {
    // Best-effort: a stranded file is preferable to a failed delete leaking
    // through to the UI.  Log so it's visible in DevTools.
    console.warn(`File fallback: could not remove ${path}`, e);
  }
}

// ── Migration from the old localStorage-only fallback ───────────────────────

/**
 * If a previous version stored everything (including content) in
 * `opendraft:fallback`, copy projects/scripts/templates over to the new
 * file-backed layout and remove the legacy entry.  Idempotent.
 */
async function migrateFromLegacyLocalStorage() {
  const legacyRaw = localStorage.getItem(LEGACY_FALLBACK_KEY);
  if (!legacyRaw) return;
  let legacy;
  try {
    legacy = JSON.parse(legacyRaw);
  } catch (e) {
    console.error('File fallback: legacy data corrupt, leaving in place', e);
    return;
  }
  const index = loadIndex();
  const isFresh =
    Object.keys(index.projects).length === 0 &&
    Object.keys(index.scripts).length === 0;

  if (legacy?.projects && typeof legacy.projects === 'object') {
    for (const [pid, p] of Object.entries(legacy.projects)) {
      if (!index.projects[pid]) index.projects[pid] = p ;
    }
  }

  if (legacy?.scripts && typeof legacy.scripts === 'object') {
    for (const [sid, entry] of Object.entries(legacy.scripts)) {
      if (!entry || !entry.meta) continue;
      // Write content to file (only if not already migrated)
      if (entry.content !== undefined && entry.content !== null) {
        const path = scriptPath(sid);
        const alreadyOnDisk = await exists(path, { relativeToLibrary: true });
        if (!alreadyOnDisk) {
          try {
            await writeScriptContent(sid, entry.content);
          } catch (err) {
            console.error(`Migration: could not persist script ${sid}`, err);
            continue;
          }
        }
      }
      if (!index.scripts[sid]) {
        index.scripts[sid] = {
          meta: entry.meta,
          project_id: entry.project_id,
        };
      }
    }
  }

  if (legacy?.templates && typeof legacy.templates === 'object') {
    for (const [tid, t] of Object.entries(legacy.templates)) {
      if (!index.templates[tid]) index.templates[tid] = t;
    }
  }

  saveIndex(index);

  // Only remove the legacy blob once the migration has actually written
  // something (or there was nothing to migrate against an empty index).
  if (isFresh || Object.keys(legacy?.scripts || {}).length === 0) {
    localStorage.removeItem(LEGACY_FALLBACK_KEY);
  } else {
    // Mark migrated so we don't repeat the work next launch but keep the
    // raw blob around for forensics.
    localStorage.setItem(`${LEGACY_FALLBACK_KEY}:migrated`, now());
    localStorage.removeItem(LEGACY_FALLBACK_KEY);
  }
}

// ── Public factory ───────────────────────────────────────────────────────────

export async function createFileFallbackStorage() {
  console.warn(
    '%c[OpenDraft] Using file-based fallback storage — desktop project library unavailable',
    'color: #ff9f43; font-weight: bold',
  );

  await ensureDir(ROOT_DIR);
  await ensureDir(SCRIPTS_DIR);
  await ensureDir(ASSETS_DIR);

  await migrateFromLegacyLocalStorage();

  // Cache app-data dir for sync getAssetUrl().
  const baseDir = await appDataDir();

  // The Location Database, kept beside the index in localStorage.
  const locationApi = createLocationApi(browserLocationStore(async (projectId) => {
    const docs = [];
    for (const [sid, s] of Object.entries(loadIndex().scripts)) {
      if (s.project_id !== projectId) continue;
      try {
        const content = await readScriptContent(sid);
        if (content) docs.push(content);
      } catch (err) {
        // One unreadable script must not stop discovery in the others.
        console.warn(`File fallback: skipping script ${sid} in location discovery`, err);
      }
    }
    return docs;
  }));

  return {
    getDemoInfo: async () => ({ demo: false, message: null }),

    // ── Projects ──────────────────────────────────────────────────────

    listProjects: async () => {
      const idx = loadIndex();
      return Object.values(idx.projects).sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
      );
    },

    createProject: async (name) => {
      const idx = loadIndex();
      const id = uuid();
      const ts = now();
      const project = {
        id, name, created_at: ts, updated_at: ts,
        properties: { ...EMPTY_PROPS }, color: '', pinned: false, sort_order: 0,
      };
      idx.projects[id] = project;
      saveIndex(idx);
      return project;
    },

    getProject: async (id) => {
      const idx = loadIndex();
      const p = idx.projects[id];
      if (!p) throw new Error(`Project not found: ${id}`);
      return p;
    },

    updateProject: async (
      id,
      updates,
    ) => {
      const idx = loadIndex();
      const p = idx.projects[id];
      if (!p) throw new Error(`Project not found: ${id}`);
      if (updates.name !== undefined) p.name = updates.name;
      if (updates.properties) p.properties = { ...p.properties, ...updates.properties };
      if (updates.color !== undefined) p.color = updates.color;
      if (updates.pinned !== undefined) p.pinned = updates.pinned;
      if (updates.sort_order !== undefined) p.sort_order = updates.sort_order;
      p.updated_at = now();
      saveIndex(idx);
      return p;
    },

    deleteProject: async (id) => {
      const idx = loadIndex();
      delete idx.projects[id];
      // Cascade: delete scripts (and their files) + assets belonging to this project
      for (const [sid, s] of Object.entries(idx.scripts)) {
        if (s.project_id === id) {
          await deleteScriptFile(sid);
          delete idx.scripts[sid];
        }
      }
      for (const [aid, a] of Object.entries(idx.assets)) {
        if (a.project_id === id) {
          try {
            const path = assetPath(id, a.filename);
            if (await exists(path, { relativeToLibrary: true })) {
              await remove(path, { relativeToLibrary: true });
            }
          } catch (e) {
            console.warn(`File fallback: could not remove asset ${aid}`, e);
          }
          delete idx.assets[aid];
        }
      }
      saveIndex(idx);
      forgetBrowserLocations(id);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },

    reorderProjects: async (items) => {
      const idx = loadIndex();
      for (const item of items) {
        if (idx.projects[item.id]) idx.projects[item.id].sort_order = item.sort_order;
      }
      saveIndex(idx);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Reordered' };
    },

    // ── Scripts ───────────────────────────────────────────────────────

    listScripts: async (projectId) => {
      const idx = loadIndex();
      return Object.values(idx.scripts)
        .filter((s) => s.project_id === projectId)
        .map((s) => s.meta)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    },

    createScript: async (
      projectId,
      scriptData,
    ) => {
      const idx = loadIndex();
      const id = uuid();
      const ts = now();
      const content = prepareReviewSave(scriptData.content ?? null);
      const sizeBytes = content == null ? 0 : await writeScriptContent(id, content);
      const meta = {
        id, title: scriptData.title, author: '', format: normalizeFormat(scriptData.format),
        created_at: ts, updated_at: ts, page_count: 0,
        size_bytes: sizeBytes, color: '', pinned: false, sort_order: 0, preview: '',
      };
      idx.scripts[id] = { meta, project_id: projectId };
      if (idx.projects[projectId]) idx.projects[projectId].updated_at = ts;
      saveIndex(idx);
      return { meta, content };
    },

    getScript: async (projectId, scriptId) => {
      const idx = loadIndex();
      const s = idx.scripts[scriptId];
      if (!s || s.project_id !== projectId) throw new Error(`Script not found: ${scriptId}`);
      const content = await readScriptContent(scriptId);
      return { meta: s.meta, content };
    },

    saveScript: async (
      projectId,
      scriptId,
      updates,
    ) => {
      const idx = loadIndex();
      const s = idx.scripts[scriptId];
      if (!s) throw new Error(`Script not found: ${scriptId}`);
      let content = undefined;
      if (updates.content !== undefined) {
        // Persist content first so a failed write does NOT also corrupt the
        // in-memory metadata (size_bytes, updated_at) before the file is good.
        const sizeBytes = await writeScriptContent(scriptId, prepareReviewSave(updates.content));
        s.meta.size_bytes = sizeBytes;
        content = prepareReviewSave(updates.content);
      }
      if (updates.title !== undefined) s.meta.title = updates.title;
      if (updates.color !== undefined) s.meta.color = updates.color;
      if (updates.pinned !== undefined) s.meta.pinned = updates.pinned;
      if (updates.sort_order !== undefined) s.meta.sort_order = updates.sort_order;
      s.meta.updated_at = now();
      if (idx.projects[projectId]) idx.projects[projectId].updated_at = s.meta.updated_at;
      saveIndex(idx);
      // If caller didn't supply content, fall through to disk for the response.
      if (content === undefined) content = await readScriptContent(scriptId);
      return { meta: s.meta, content };
    },

    reorderScripts: async (
      _projectId,
      items,
    ) => {
      const idx = loadIndex();
      for (const item of items) {
        if (idx.scripts[item.id]) idx.scripts[item.id].meta.sort_order = item.sort_order;
      }
      saveIndex(idx);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Reordered' };
    },

    duplicateScript: async (projectId, scriptId) => {
      const idx = loadIndex();
      const orig = idx.scripts[scriptId];
      if (!orig) throw new Error(`Script not found: ${scriptId}`);
      const id = uuid();
      const ts = now();
      const content = await readScriptContent(scriptId);
      const sizeBytes = content == null ? 0 : await writeScriptContent(id, content);
      const meta = {
        ...orig.meta, id, title: `${orig.meta.title} (Copy)`,
        created_at: ts, updated_at: ts, size_bytes: sizeBytes,
      };
      idx.scripts[id] = { meta, project_id: projectId };
      saveIndex(idx);
      return { meta, content };
    },

    deleteScript: async (_projectId, scriptId) => {
      const idx = loadIndex();
      delete idx.scripts[scriptId];
      saveIndex(idx);
      await deleteScriptFile(scriptId);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },

    // ── Versions (no-op in fallback) ─────────────────────────────────

    checkin: async () => {
      throw new Error('Versioning is not available in file-fallback mode');
    },
    getVersions: async () => [],
    getVersionDiff: async () => ({ diff: '', from_hash: '', to_hash: '' }),
    getScriptAtVersion: async () => {
      throw new Error('Versioning is not available in file-fallback mode');
    },
    restoreVersion: async () => {
      throw new Error('Versioning is not available in file-fallback mode');
    },
    deleteVersion: async () => {
      throw new Error('Versioning is not available in file-fallback mode');
    },

    // ── Collaboration (network-only) ─────────────────────────────────

    createCollabInvite: async () => {
      throw new Error('Collaboration requires the project library');
    },
    validateCollabSession: async () => {
      throw new Error('Collaboration requires the project library');
    },
    listCollabSessions: async () => [],
    // i18n-ignore status payload returned by the storage layer, never shown
    revokeCollabSession: async () => ({ message: 'ok' }),
    // i18n-ignore status payload returned by the storage layer, never shown
    revokeAllCollabSessions: async () => ({ message: 'ok' }),

    // ── Assets ────────────────────────────────────────────────────────

    listAssets: async (projectId) => {
      const idx = loadIndex();
      return Object.values(idx.assets)
        .filter((a) => a.project_id === projectId)
        .map((a) => ({
          id: a.id,
          filename: a.filename,
          original_name: a.original_name,
          mime_type: a.mime_type,
          size_bytes: a.size_bytes,
          tags: a.tags,
          created_at: a.created_at,
        }))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },

    uploadAsset: async (projectId, file, tags = []) => {
      const idx = loadIndex();
      const id = uuid();
      const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
      const filename = ext ? `${id}.${ext}` : id;
      const ts = now();
      const projectAssetDir = `${ASSETS_DIR}/${projectId}`;
      await ensureDir(projectAssetDir);
      const buffer = new Uint8Array(await file.arrayBuffer());
      try {
        await writeFile(`${projectAssetDir}/${filename}`, buffer, {
          relativeToLibrary: true,
        });
      } catch (e) {
        throw new Error(
          `Could not write asset file: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      const meta = {
        id,
        project_id: projectId,
        filename,
        original_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        size_bytes: file.size,
        tags,
        created_at: ts,
      };
      idx.assets[id] = meta;
      saveIndex(idx);
      return {
        id,
        filename,
        original_name: meta.original_name,
        mime_type: meta.mime_type,
        size_bytes: meta.size_bytes,
        tags: meta.tags,
        created_at: ts,
      };
    },

    getAssetBytes: async (_projectId, assetId) => {
      const idx = loadIndex();
      const a = idx.assets[assetId];
      if (!a) throw new Error(`Asset not found: ${assetId}`);
      return readFile(assetPath(a.project_id, a.filename), {
        relativeToLibrary: true,
      });
    },

    updateAssetTags: async (
      _projectId,
      assetId,
      tags,
    ) => {
      const idx = loadIndex();
      const a = idx.assets[assetId];
      if (!a) throw new Error(`Asset not found: ${assetId}`);
      a.tags = tags;
      saveIndex(idx);
    },

    getAssetUrl: (projectId, assetId, filename) => {
      const idx = loadIndex();
      const meta = idx.assets[assetId];
      const fn = filename || (meta && meta.filename) || assetId;
      // baseDir is captured from appDataDir() above; joinPath is async, so
      // synthesize the path directly.  AppData paths use forward slashes for
      // convertFileSrc on all platforms.
      const filePath = `${baseDir}/${ASSETS_DIR}/${projectId}/${fn}`;
      return convertFileSrc(filePath);
    },

    deleteAsset: async (projectId, assetId) => {
      const idx = loadIndex();
      const a = idx.assets[assetId];
      if (!a) return;
      try {
        const path = assetPath(projectId, a.filename);
        if (await exists(path, { relativeToLibrary: true })) {
          await remove(path, { relativeToLibrary: true });
        }
      } catch (e) {
        console.warn(`File fallback: could not remove asset file`, e);
      }
      delete idx.assets[assetId];
      saveIndex(idx);
    },

    fetchLinkPreview: async (url) => {
      return { url, title: '', description: '', image: '', site_name: '' };
    },

    // ── Locations ─────────────────────────────────────────────────────

    ...locationApi,

    // ── Formatting templates ─────────────────────────────────────────

    listFormattingTemplates: async () => {
      const idx = loadIndex();
      return Object.values(idx.templates);
    },
    createFormattingTemplate: async (template) => {
      const idx = loadIndex();
      const id = uuid();
      const ts = now();
      const t = { ...template, id, created_at: ts, updated_at: ts };
      idx.templates[id] = t;
      saveIndex(idx);
      return t;
    },
    updateFormattingTemplate: async (id, template) => {
      const idx = loadIndex();
      idx.templates[id] = { ...idx.templates[id], ...template, updated_at: now() };
      saveIndex(idx);
      return idx.templates[id];
    },
    deleteFormattingTemplate: async (id) => {
      const idx = loadIndex();
      delete idx.templates[id];
      saveIndex(idx);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },
  };
}
