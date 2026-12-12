import { uuid } from '../utils/uuid.js';
import { prepareReviewSave } from '../utils/reviewSave.js';
import { libraryBridge } from '../desktop/library.js';
import { convertFileSrc } from '../desktop/bridge.js';
import { appDataDir } from '../desktop/paths.js';
import { getCollabWsUrl } from '../config.js';


import { looksLikeTreatment } from '../utils/scriptFormat.js';
import { createLocationApi } from './localLocations.js';

function now() {
  return new Date().toISOString();
}

function shortHash(id) {
  return id.slice(0, 7);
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

/**
 * Get the HTTP base URL for the collab server API.
 * Converts ws:// → http://, wss:// → https://
 */
function getCollabApiBase() {
  const wsUrl = getCollabWsUrl();
  return wsUrl.replace(/^ws(s?):\/\//, 'http$1://');
}

/**
 * Make an authenticated request to the collab server.
 * Uses the shared authenticated transport.
 */
async function collabRequest(path, options) {
  // authedFetch attaches the access token (the collab server requires it for
  // write operations) and renews it on 401 — access tokens last minutes, so
  // an expired one is routine and must not sign the user out.
  const { authedFetch, sessionSurvivesUnauthorized } = await import('./authedFetch.js');
  const { useSettingsStore } = await import('../stores/settingsStore.js');
  const base = getCollabApiBase();
  const url = `${base}${path}`;

  console.log(`[collabRequest] ${options?.method || 'GET'} ${url}`);
  const res = await authedFetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`[collabRequest] ${url} → ${res.status}: ${detail}`);
    // Clear stale auth on 401 so the UI prompts for re-login — unless the
    // refresh failed for a transient reason and the session is still good.
    if (res.status === 401 && !sessionSurvivesUnauthorized()) {
      useSettingsStore.getState().clearCollabAuth();
    }
    throw new Error(`Collab API error ${res.status}: ${detail}`);
  }
  return res.json();
}

/**
 * Run one of the linked-file hooks (issue #135) without letting it fail the
 * write that triggered it. The library copy is already safe by the time these
 * run; a file that could not be written is recorded as pending by the hook.
 */
async function linkedFileHook(run) {
  try {
    const lf = await import('./linkedFiles.js');
    if (!lf.linkingSupported()) return;
    await run(lf);
  } catch (err) {
    console.error('[local-storage] linked-file update failed:', err);
  }
}

/** Bind the editor API to the desktop's project-folder store. */
export async function createLocalStorage() {
  const library = libraryBridge();
  await library.libraryPing();
  const baseDir = await appDataDir();
  const assetNames = new Map((await library.libraryAssetCatalog()).map(({ id, filename }) => [id, filename]));
  const locationApi = createLocationApi({
    read: projectId => library.libraryLocationRead({ projectId }),
    write: (projectId, locations, previous) => library.libraryLocationWrite({
      projectId, locations, ...(previous !== undefined ? { original: previous === null ? null : JSON.stringify(previous) } : {}),
    }),
    scriptDocs: projectId => library.libraryLocationScripts({ projectId }),
  });

  async function writeAsset(projectId, asset, bytes, replace = false) {
    const saved = await library.libraryAssetRecord({ projectId, asset, bytes, replace });
    assetNames.set(saved.id, saved.filename);
    return saved;
  }

  return {
    listProjects: () => library.libraryProjectList(),

    createProject: (name) => library.libraryProjectCreate({ name, properties: EMPTY_PROPS }),

    getProject: (projectId) => library.libraryProjectRead({ projectId }),

    updateProject: (
      projectId,
      changes,
    ) => library.libraryProjectUpdate({ projectId, changes }),

    async deleteProject(projectId) {
      const scriptIds = await library.libraryProjectDelete({ projectId });
      await linkedFileHook(lf => lf.afterProjectDeleted(scriptIds));
      // i18n-ignore storage status returned to the caller
      return { message: 'deleted' };
    },

    async reorderProjects(items) {
      await library.libraryProjectReorder({ items });
      // i18n-ignore storage status returned to the caller
      return { message: 'ok' };
    },

    listScripts: (projectId) => library.libraryScriptList({ projectId }),

    getScript: (projectId, scriptId) => library.libraryScriptRead({ projectId, scriptId }),

    async createScript(
      projectId, data,
    ) {
      const { skipFileSync, title, content, format } = data;
      const script = await library.libraryScriptCreate({ projectId, data: { title, content: prepareReviewSave(content), format } });
      if (!skipFileSync) await linkedFileHook(lf => lf.afterScriptCreated(projectId, {
        id: script.meta.id, title, format: script.meta.format, content: content ?? null,
      }));
      return script;
    },

    async saveScript(projectId, scriptId, data


) {
      const { skipFileSync, ...changes } = data;
      if (changes.content !== undefined) changes.content = prepareReviewSave(changes.content);
      const { titleChanged, ...script } = await library.libraryScriptSave({ projectId, scriptId, data: changes });
      if (!skipFileSync && (data.content !== undefined || titleChanged)) {
        await linkedFileHook(lf => lf.afterScriptSaved(projectId, scriptId, {
          title: script.meta.title, titleChanged, contentChanged: data.content !== undefined,
          content: script.content, meta: script.meta,
        }));
      }
      return script;
    },

    async deleteScript(projectId, scriptId) {
      await library.libraryScriptDelete({ projectId, scriptId });
      await linkedFileHook(lf => lf.afterScriptDeleted(projectId, scriptId));
      // i18n-ignore storage status returned to the caller
      return { message: 'deleted' };
    },

    async reorderScripts(projectId, items) {
      await library.libraryScriptReorder({ projectId, items });
      // i18n-ignore storage status returned to the caller
      return { message: 'ok' };
    },

    async duplicateScript(projectId, scriptId) {
      const script = await library.libraryScriptDuplicate({ projectId, scriptId });
      await linkedFileHook(lf => lf.afterScriptCreated(projectId, {
        id: script.meta.id, title: script.meta.title, format: script.meta.format, content: script.content,
      }));
      return script;
    },

    checkin: (projectId, message) => library.libraryVersionCreate({ projectId, message }),

    getVersions: (projectId, scriptId) => library.libraryVersionList({ projectId, scriptId }),

    async restoreVersion(projectId, hash) {
      const version = await library.libraryVersionRestore({ projectId, hash });
      await linkedFileHook(lf => lf.afterVersionRestored(projectId));
      return version;
    },

    async deleteVersion(projectId, hash) {
      await library.libraryVersionDelete({ projectId, hash });
      // i18n-ignore storage status returned to the caller
      return { message: `Deleted version ${shortHash(hash)}` };
    },

    async getVersionDiff(
      projectId,
      fromHash,
      toHash,
    ) {
      // Get scripts for both versions
      const [fromScripts, toScripts] = await Promise.all([
        library.libraryVersionScripts({ projectId, hash: fromHash }),
        library.libraryVersionScripts({ projectId, hash: toHash }),
      ]);

      const fromMap = new Map(fromScripts.map(s => [s.script_id, s]));
      const toMap = new Map(toScripts.map(s => [s.script_id, s]));
      const allIds = new Set([...fromMap.keys(), ...toMap.keys()]);

      const lines = [];

      for (const sid of allIds) {
        const from = fromMap.get(sid);
        const to = toMap.get(sid);
        const title = to?.title || from?.title || sid;

        if (!from && to) {
          lines.push(`+++ New script: ${title}`);
        } else if (from && !to) {
          lines.push(`--- Deleted script: ${title}`);
        } else if (from && to && from.content_hash !== to.content_hash) {
          lines.push(`--- ${title}`);
          lines.push(`+++ ${title}`);
          lines.push('@@ modified @@');

          // Only do line diff if we have content
          const fromContent = from.content || '';
          const toContent = to.content || '';
          const fLines = fromContent.split('\n');
          const tLines = toContent.split('\n');
          const maxLen = Math.max(fLines.length, tLines.length);
          for (let i = 0; i < maxLen; i++) {
            if (fLines[i] !== tLines[i]) {
              if (fLines[i]) lines.push(`-${fLines[i]}`);
              if (tLines[i]) lines.push(`+${tLines[i]}`);
            }
          }
        }
      }

      return {
        diff: lines.join('\n') || 'No differences found.',
        from_hash: fromHash,
        to_hash: toHash,
      };
    },

    async getScriptAtVersion(
      projectId,
      hash,
      scriptId,
    ) {
      const scripts = await library.libraryVersionScripts({ projectId, hash });
      const found = scripts.find(s => s.script_id === scriptId);
      if (!found) throw new Error(`Script ${scriptId} not found in version ${hash}`);

      let content = null;
      if (found.content) {
        try { content = JSON.parse(found.content); } catch { /* invalid JSON */ }
      }

      return {
        meta: {
          id: found.script_id, title: found.title, author: '',
          format: found.format || (looksLikeTreatment(content) ? 'treatment' : 'screenplay'),
          created_at: '', updated_at: '', page_count: 0, size_bytes: 0,
          color: '', pinned: false, sort_order: 0, preview: '',
        },
        content,
      };
    },

    async createCollabInvite(
      projectId,
      scriptId,
      collaboratorName,
      role = 'editor',
      expiresInHours = 1,
      sessionNonce = '',
    ) {
      return collabRequest('/api/collab/invite', {
        method: 'POST',
        body: JSON.stringify({
          project_id: projectId,
          script_id: scriptId,
          collaborator_name: collaboratorName,
          role,
          expires_in_hours: expiresInHours,
          session_nonce: sessionNonce,
        }),
      });
    },

    async validateCollabSession(token) {
      return collabRequest(`/api/collab/session/${token}`);
    },

    async listCollabSessions(projectId, scriptId) {
      return collabRequest(`/api/collab/sessions/${projectId}/${scriptId}`);
    },

    async revokeCollabSession(token) {
      return collabRequest(`/api/collab/session/${token}`, { method: 'DELETE' });
    },

    async revokeAllCollabSessions(projectId, scriptId) {
      return collabRequest(`/api/collab/sessions/${projectId}/${scriptId}`, { method: 'DELETE' });
    },

    listAssets: (projectId) => library.libraryAssetList({ projectId }),

    async uploadAsset(projectId, file, tags = []) {
      const id = uuid();
      const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
      const asset = { id, filename: ext ? `${id}.${ext}` : id, original_name: file.name,
        mime_type: file.type || 'application/octet-stream', size_bytes: file.size, tags, created_at: now() };
      return writeAsset(projectId, asset, new Uint8Array(await file.arrayBuffer()));
    },

    async importAsset(projectId, input) {
      const asset = { id: input.id, filename: input.filename, original_name: input.filename,
        mime_type: input.mime_type || 'application/octet-stream', size_bytes: input.bytes.byteLength,
        tags: [], created_at: now() };
      await writeAsset(projectId, asset, input.bytes);
    },

    getAssetBytes: (projectId, assetId) => library.libraryAssetRead({ projectId, assetId }),

    updateAssetTags: (projectId, assetId, tags) =>
      library.libraryAssetTags({ projectId, assetId, tags }),

    getAssetUrl: (projectId, assetId, filename) =>
      convertFileSrc(`${baseDir}/assets/${projectId}/${filename || assetNames.get(assetId) || assetId}`),

    async deleteAsset(projectId, assetId) {
      await library.libraryAssetRemove({ projectId, assetId });
      assetNames.delete(assetId);
    },

    ...locationApi,

    // Keep the link usable without resolving metadata from its destination.
    async fetchLinkPreview(url) {
      return { url, title: '', description: '', image: '', site_name: '' };
    },

    listFormattingTemplates: () => library.libraryTemplateList(),

    createFormattingTemplate: (template) => library.libraryTemplateRecord({ template }),

    updateFormattingTemplate: (id, template) => library.libraryTemplateRecord({ template, id }),

    deleteFormattingTemplate: (id) => library.libraryTemplateDelete({ id }),

    async _registerImportedAsset({ project_id: projectId, ...asset }, bytes) {
      await writeAsset(projectId, asset, bytes, true);
    },
  };
}
