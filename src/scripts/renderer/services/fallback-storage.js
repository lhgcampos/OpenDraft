import { uuid } from '../utils/uuid.js';
import { prepareReviewSave } from '../utils/reviewSave.js';


import { normalizeFormat } from '../utils/scriptFormat.js';
import { browserLocationStore, createLocationApi, forgetBrowserLocations } from './localLocations.js';

const STORAGE_KEY = 'opendraft:fallback';


function now() {
  return new Date().toISOString();
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* corrupt data */ }
  return { projects: {}, scripts: {}, templates: {} };
}

function saveData(data) {
  // Propagate failures (quota exceeded, security errors) so the editor's
  // save promise rejects and the user sees a "Save failed" indicator.
  // Swallowing the error here is what produced the silent-loss bug on
  // Windows users whose fallback storage filled up.
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('Fallback storage: failed to save (quota exceeded?)', e);
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Local storage save failed: ${msg}`);
  }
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

export function createFallbackStorage() {
  console.warn(
    '%c[OpenDraft] Using localStorage fallback — desktop storage unavailable',
    'color: #ff9f43; font-weight: bold'
  );

  // The Location Database, kept in its own localStorage key per project.
  const locationApi = createLocationApi(browserLocationStore(async (projectId) =>
    Object.values(loadData().scripts)
      .filter((s) => s.project_id === projectId && s.content)
      .map((s) => s.content),
  ));

  return {
    getDemoInfo: async () => ({ demo: false, message: null }),

    // ── Projects ──────────────────────────────────────────────────────

    listProjects: async () => {
      const data = loadData();
      return Object.values(data.projects).sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
    },

    createProject: async (name) => {
      const data = loadData();
      const id = uuid();
      const ts = now();
      const project = {
        id, name, created_at: ts, updated_at: ts,
        properties: { ...EMPTY_PROPS }, color: '', pinned: false, sort_order: 0,
      };
      data.projects[id] = project;
      saveData(data);
      return project;
    },

    getProject: async (id) => {
      const data = loadData();
      const p = data.projects[id];
      if (!p) throw new Error(`Project not found: ${id}`);
      return p;
    },

    updateProject: async (
      id,
      updates,
    ) => {
      const data = loadData();
      const p = data.projects[id];
      if (!p) throw new Error(`Project not found: ${id}`);
      if (updates.name !== undefined) p.name = updates.name;
      if (updates.properties) p.properties = { ...p.properties, ...updates.properties };
      if (updates.color !== undefined) p.color = updates.color;
      if (updates.pinned !== undefined) p.pinned = updates.pinned;
      if (updates.sort_order !== undefined) p.sort_order = updates.sort_order;
      p.updated_at = now();
      saveData(data);
      return p;
    },

    deleteProject: async (id) => {
      const data = loadData();
      delete data.projects[id];
      // Delete all scripts for this project
      for (const [sid, s] of Object.entries(data.scripts)) {
        if (s.project_id === id) delete data.scripts[sid];
      }
      saveData(data);
      forgetBrowserLocations(id);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },

    reorderProjects: async (items) => {
      const data = loadData();
      for (const item of items) {
        if (data.projects[item.id]) data.projects[item.id].sort_order = item.sort_order;
      }
      saveData(data);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Reordered' };
    },

    // ── Scripts ───────────────────────────────────────────────────────

    listScripts: async (projectId) => {
      const data = loadData();
      return Object.values(data.scripts)
        .filter((s) => s.project_id === projectId)
        .map((s) => s.meta)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    },

    createScript: async (projectId, scriptData) => {
      const data = loadData();
      const id = uuid();
      const ts = now();
      const content = prepareReviewSave(scriptData.content || null);
      const contentStr = content ? JSON.stringify(content) : '';
      const meta = {
        id, title: scriptData.title, author: '', format: normalizeFormat(scriptData.format),
        created_at: ts, updated_at: ts, page_count: 0,
        size_bytes: contentStr.length, color: '', pinned: false, sort_order: 0, preview: '',
      };
      data.scripts[id] = { meta, content, project_id: projectId };
      // Update project timestamp
      if (data.projects[projectId]) data.projects[projectId].updated_at = ts;
      saveData(data);
      return { meta, content };
    },

    getScript: async (projectId, scriptId) => {
      const data = loadData();
      const s = data.scripts[scriptId];
      if (!s || s.project_id !== projectId) throw new Error(`Script not found: ${scriptId}`);
      return { meta: s.meta, content: s.content };
    },

    saveScript: async (
      projectId,
      scriptId,
      updates,
    ) => {
      const data = loadData();
      const s = data.scripts[scriptId];
      if (!s) throw new Error(`Script not found: ${scriptId}`);
      if (updates.title !== undefined) s.meta.title = updates.title;
      if (updates.content !== undefined) {
        s.content = prepareReviewSave(updates.content);
        s.meta.size_bytes = JSON.stringify(s.content).length;
      }
      if (updates.color !== undefined) s.meta.color = updates.color;
      if (updates.pinned !== undefined) s.meta.pinned = updates.pinned;
      if (updates.sort_order !== undefined) s.meta.sort_order = updates.sort_order;
      s.meta.updated_at = now();
      if (data.projects[projectId]) data.projects[projectId].updated_at = now();
      saveData(data);
      return { meta: s.meta, content: s.content };
    },

    reorderScripts: async (_projectId, items) => {
      const data = loadData();
      for (const item of items) {
        if (data.scripts[item.id]) data.scripts[item.id].meta.sort_order = item.sort_order;
      }
      saveData(data);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Reordered' };
    },

    duplicateScript: async (projectId, scriptId) => {
      const data = loadData();
      const orig = data.scripts[scriptId];
      if (!orig) throw new Error(`Script not found: ${scriptId}`);
      const id = uuid();
      const ts = now();
      const meta = { ...orig.meta, id, title: `${orig.meta.title} (Copy)`, created_at: ts, updated_at: ts };
      data.scripts[id] = { meta, content: JSON.parse(JSON.stringify(orig.content)), project_id: projectId };
      saveData(data);
      return { meta, content: data.scripts[id].content };
    },

    deleteScript: async (_projectId, scriptId) => {
      const data = loadData();
      delete data.scripts[scriptId];
      saveData(data);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },

    // ── Versions (no-op in fallback) ─────────────────────────────────

    checkin: async () => {
      throw new Error('Versioning is not available in fallback storage mode');
    },
    getVersions: async () => [],
    getVersionDiff: async () => ({ diff: '', from_hash: '', to_hash: '' }),
    getScriptAtVersion: async () => { throw new Error('Not available in fallback mode'); },
    restoreVersion: async () => { throw new Error('Not available in fallback mode'); },
    deleteVersion: async () => { throw new Error('Not available in fallback mode'); },

    // ── Collaboration (pass-through — still works via HTTP) ──────────

    createCollabInvite: async () => { throw new Error('Collaboration requires network access'); },
    validateCollabSession: async () => { throw new Error('Not available'); },
    listCollabSessions: async () => [],
    // i18n-ignore status payload returned by the storage layer, never shown
    revokeCollabSession: async () => ({ message: 'ok' }),
    // i18n-ignore status payload returned by the storage layer, never shown
    revokeAllCollabSessions: async () => ({ message: 'ok' }),

    // ── Assets (not supported in fallback) ───────────────────────────

    listAssets: async () => [],
    uploadAsset: async () => { throw new Error('Asset uploads are not available in fallback storage mode'); },
    deleteAsset: async () => {},
    updateAssetTags: async () => {},
    getAssetUrl: () => '',
    fetchLinkPreview: async () => ({ url: '', title: '', description: '', image: '', site_name: '' }),

    // ── Locations ─────────────────────────────────────────────────────

    ...locationApi,

    // ── Formatting templates ─────────────────────────────────────────

    listFormattingTemplates: async () => {
      const data = loadData();
      return Object.values(data.templates);
    },
    createFormattingTemplate: async (template) => {
      const data = loadData();
      const id = uuid();
      const ts = now();
      const t = { ...template, id, created_at: ts, updated_at: ts };
      data.templates[id] = t;
      saveData(data);
      return t;
    },
    updateFormattingTemplate: async (id, template) => {
      const data = loadData();
      data.templates[id] = { ...data.templates[id], ...template, updated_at: now() };
      saveData(data);
      return data.templates[id];
    },
    deleteFormattingTemplate: async (id) => {
      const data = loadData();
      delete data.templates[id];
      saveData(data);
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'Deleted' };
    },
  };
}
