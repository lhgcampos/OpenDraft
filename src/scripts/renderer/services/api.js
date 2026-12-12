import { prepareScriptWrite } from '../utils/reviewSave.js';
import { getApiBase, getCollabWsUrl } from '../config.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import { authedFetch, sessionSurvivesUnauthorized } from './authedFetch.js';
import { getDeviceId } from './deviceId.js';
import { t } from '../i18n/index.js';
import { sanitizeLocations } from '../utils/locationData.js';

/**
 * Custom events dispatched by the API client so UI components (AuthGate) can
 * react to auth/quota failures from any backend call site without each caller
 * having to handle them.
 *
 *   opendraft:auth-required    — 401 / no token (prompt login)
 *   opendraft:email-unverified — 403 email_not_verified (prompt OTP)
 *   opendraft:quota-exceeded   — 402 with the quota payload in event.detail
 */


/** For a 402 quota_exceeded error: which limit was reached. */
export function quotaKind(error) {
  if (!(error instanceof ApiError) || error.status !== 402) return null;
  const detail = (error.body )?.detail;
  return detail?.kind === 'storage' || detail?.kind === 'upload' ? detail.kind : 'files';
}

export class ApiError extends Error {
  status;
  body;
  /** True when the API client has already surfaced this error to the user via
   *  an AuthGate event (sign-in prompt, quota dialog, verify-email prompt).
   *  Call sites should NOT show an additional toast when this is true, or
   *  the user sees both the nice dialog and the raw "API error 402: ..." */
  handled;
  constructor(status, body, message, handled = false) {
    super(message);
    this.status = status;
    this.body = body;
    this.handled = handled;
  }
}

export function dispatchApiEvent(name, detail) {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    /* no-op in non-browser envs (SSR/tests) */
  }
}

/**
 * Parse a non-OK response, fire the appropriate AuthGate event, and throw
 * an ApiError carrying the status + parsed body. Shared by api.ts, cloudApi.ts,
 * and any other backend caller.
 */
export async function handleNonOkResponse(res, label, stillCurrent) {
  let parsedBody = null;
  const rawText = await res.text().catch(() => '');
  try {
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsedBody = rawText;
  }

  if (stillCurrent && !stillCurrent()) throw new Error('Cloud account or server changed');

  // Track whether we surface this error via a dedicated dialog so callers
  // know to suppress their own toast.
  let handled = false;

  if (res.status === 401) {
    if (sessionSurvivesUnauthorized()) {
      // The refresh failed for a transient reason (rate limit, server down)
      // and authedFetch kept the session. Signing out here would throw away
      // a refresh token that still works; let the caller report the error.
      console.warn(`[${label}] 401 after a failed session refresh; keeping the session`);
      throw new ApiError(
        res.status,
        parsedBody,
        t('messages:auth.renewFailed'),
        false,
      );
    }
    // authedFetch has already cleared auth if refresh was refused; ensure
    // it's cleared for the no-refresh-token path too.
    useSettingsStore.getState().clearCollabAuth();
    dispatchApiEvent('opendraft:auth-required');
    handled = true;
  } else if (res.status === 403) {
    const detail = (parsedBody )?.detail;
    if (detail && typeof detail === 'object' && detail.error === 'email_not_verified') {
      dispatchApiEvent('opendraft:email-unverified');
      handled = true;
    }
  } else if (res.status === 402) {
    const detail = (parsedBody )?.detail;
    if (detail && typeof detail === 'object' && detail.error === 'quota_exceeded') {
      dispatchApiEvent('opendraft:quota-exceeded', detail );
      handled = true;
    }
  }

  throw new ApiError(
    res.status,
    parsedBody,
    `${label} error ${res.status}: ${rawText || res.statusText}`,
    handled,
  );
}

async function request(path, options) {
  const headers = {
    'Content-Type': 'application/json',
    // Lets the server's activity log say which device made a change.
    'X-Device-Id': getDeviceId(),
    ...(options?.headers ),
  };
  const res = await authedFetch(`${getApiBase()}${path}`, { ...options, headers });
  if (!res.ok) await handleNonOkResponse(res, 'API');
  return res.json();
}

/** Authenticated request to the collab server (not the Python backend). */
async function collabServerRequest(path, options) {
  const base = getCollabWsUrl().replace(/^ws(s?):\/\//, 'http$1://');
  const headers = {
    'Content-Type': 'application/json',
    ...(options?.headers ),
  };
  const res = await authedFetch(`${base}${path}`, { ...options, headers });
  if (!res.ok) await handleNonOkResponse(res, 'Collab API');
  return res.json();
}

// ── Types ────────────────────────────────────────────────────────────────────


/** Projects shared with you have ids starting with "~". */
export const isSharedProjectId = (id) => !!id && id.startsWith('~');


export const api = {
  // Demo mode
  getDemoInfo: () => request('/demo-info'),

  // Projects
  listProjects: () =>
    request('/projects/').then((r) => r.projects),

  createProject: (name) =>
    request('/projects/', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  getProject: (id) => request(`/projects/${id}`),

  updateProject: (id, data) =>
    request(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteProject: (id) =>
    request(`/projects/${id}`, { method: 'DELETE' }),

  reorderProjects: (items) =>
    request('/projects/reorder', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  // Scripts
  listScripts: (projectId, includePreview = false) =>
    request(`/projects/${projectId}/scripts/${includePreview ? '?include_preview=true' : ''}`),

  // skipFileSync: desktop only — the write came from a linked file, so it must
  // not be written straight back to it (services/linkedFiles). Ignored elsewhere.
  createScript: (projectId, data) =>
    request(`/projects/${projectId}/scripts/`, {
      method: 'POST',
      body: JSON.stringify(prepareScriptWrite(data)),
    }),

  getScript: (projectId, scriptId) =>
    request(`/projects/${projectId}/scripts/${scriptId}`),

  saveScript: (projectId, scriptId, data) =>
    request(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'PUT',
      body: JSON.stringify(prepareScriptWrite(data)),
    }),

  reorderScripts: (projectId, items) =>
    request(`/projects/${projectId}/scripts/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  duplicateScript: (projectId, scriptId) =>
    request(`/projects/${projectId}/scripts/${scriptId}/duplicate`, {
      method: 'POST',
    }),

  deleteScript: (projectId, scriptId) =>
    request(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'DELETE',
    }),

  // Versions (git-based)
  checkin: (projectId, message) =>
    request(`/projects/${projectId}/versions/checkin`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  getVersions: (projectId, scriptId) => {
    const qs = scriptId ? `?script_id=${encodeURIComponent(scriptId)}` : '';
    return request(`/projects/${projectId}/versions/${qs}`);
  },

  getVersionDiff: (projectId, fromHash, toHash) =>
    request(
      `/projects/${projectId}/versions/diff?from_hash=${encodeURIComponent(fromHash)}&to_hash=${encodeURIComponent(toHash)}`
    ),

  getScriptAtVersion: (projectId, hash, scriptId) =>
    request(
      `/projects/${projectId}/versions/${encodeURIComponent(hash)}/scripts/${encodeURIComponent(scriptId)}`
    ),

  restoreVersion: (projectId, hash) =>
    request(`/projects/${projectId}/versions/restore/${hash}`, {
      method: 'POST',
    }),

  /** Remove one checkpoint from the history; the scripts themselves are untouched. */
  deleteVersion: (projectId, hash) =>
    request(`/projects/${projectId}/versions/${encodeURIComponent(hash)}`, {
      method: 'DELETE',
    }),

  // Collaboration (routed to collab server, not Python backend)
  createCollabInvite: (projectId, scriptId, collaboratorName, role = 'editor', expiresInHours = 1, sessionNonce = '') =>
    collabServerRequest('/api/collab/invite', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, script_id: scriptId, collaborator_name: collaboratorName, role, expires_in_hours: expiresInHours, session_nonce: sessionNonce }),
    }),

  validateCollabSession: (token) =>
    collabServerRequest(`/api/collab/session/${token}`),

  listCollabSessions: (projectId, scriptId) =>
    collabServerRequest(`/api/collab/sessions/${projectId}/${scriptId}`),

  revokeCollabSession: (token) =>
    collabServerRequest(`/api/collab/session/${token}`, { method: 'DELETE' }),

  revokeAllCollabSessions: (projectId, scriptId) =>
    collabServerRequest(`/api/collab/sessions/${projectId}/${scriptId}`, { method: 'DELETE' }),

  // Assets
  listAssets: async (projectId) => {
    const data = await request(`/projects/${projectId}/assets/`);
    return data.assets || [];
  },

  uploadAsset: async (projectId, file, tags = []) => {
    const formData = new FormData();
    formData.append('file', file);
    if (tags.length) formData.append('tags', tags.join(','));
    // Multipart — do NOT set Content-Type; the browser adds the boundary.
    const res = await authedFetch(`${getApiBase()}/projects/${projectId}/assets/upload`, {
      method: 'POST',
      body: formData,
      headers: { 'X-Device-Id': getDeviceId() },
    });
    if (!res.ok) await handleNonOkResponse(res, 'Upload');
    return res.json();
  },

  deleteAsset: async (projectId, assetId) => {
    await request(`/projects/${projectId}/assets/${assetId}`, { method: 'DELETE' });
  },

  updateAssetTags: async (projectId, assetId, tags) => {
    await request(`/projects/${projectId}/assets/${assetId}/tags`, {
      method: 'PUT',
      body: JSON.stringify(tags),
    });
  },

  getAssetUrl: (projectId, assetId, _filename) => {
    return `${getApiBase().replace(/\/api$/, '')}/api/projects/${projectId}/assets/${assetId}`;
  },

  fetchLinkPreview: async (url) => {
    return request('/link/preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  // Locations
  listLocations: async (projectId) => {
    const data = await request(`/projects/${projectId}/locations/`);
    // Records written before a field existed come back without it.
    return sanitizeLocations(data);
  },

  createLocation: (projectId, data) =>
    request(`/projects/${projectId}/locations/`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateLocation: (projectId, locId, data) =>
    request(`/projects/${projectId}/locations/${locId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteLocation: (projectId, locId) =>
    request(`/projects/${projectId}/locations/${locId}`, {
      method: 'DELETE',
    }),

  discoverLocations: (projectId) =>
    request(
      `/projects/${projectId}/locations/discover`,
      { method: 'POST' },
    ),

  // Formatting templates
  listFormattingTemplates: () =>
    request('/formatting-templates/'),

  createFormattingTemplate: (template) =>
    request('/formatting-templates/', {
      method: 'POST',
      body: JSON.stringify(template),
    }),

  updateFormattingTemplate: (id, template) =>
    request(`/formatting-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(template),
    }),

  deleteFormattingTemplate: (id) =>
    request(`/formatting-templates/${id}`, { method: 'DELETE' }),
};

// ── Local storage initialisation ────────────────────────────────────────────
// The desktop app uses its project library. The web deployment keeps
// the HTTP backend.
//
// Must be called once before the React tree renders (see main.tsx).

export async function initStorage() {
  const { setCompat } = await import('./compat.js');
  // Load the local filesystem and project library only on desktop.
  const { isNativeApp } = await import('./platform.js');
  const { useStorageStatusStore } = await import('../stores/storageStatusStore.js');

  if (!isNativeApp()) {
    setCompat('storage', 'Storage', 'primary',
      'HTTP API (Python backend)', 'localStorage (browser fallback)');
    useStorageStatusStore.getState().setMode('http');
    return;                                           // ← web: nothing changes
  }

  try {
    // Fall back if desktop persistence cannot initialize.
    const { createLocalStorage } = await import('./local-storage.js');
    const localApi = await new Promise(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(
            'Desktop project library initialization timed out (15 s)'
          )),
          15_000,
        );
        createLocalStorage()
          .then((api) => { clearTimeout(timer); resolve(api); })
          .catch((err) => { clearTimeout(timer); reject(err); });
      },
    );
    // Swap every method on the existing `api` object so all call-sites pick
    // up the local implementation automatically.
    Object.assign(api, localApi);
    setCompat('storage', 'Storage', 'primary',
      'OpenDraft project files', 'File-based fallback (AppData)');
    useStorageStatusStore.getState().setMode('project-files');

    // ── Recovery: the project library is available, drain anything that landed in the file
    //    fallback during a previous degraded session.  Never overwrites —
    //    duplicate names get a `(recovered)` suffix.  Runs in the background
    //    so it doesn't block app startup.
    void (async () => {
      try {
        const { migrateFileFallbackToProjectLibrary } = await import('./file-fallback-recovery.js');
        const result = await migrateFileFallbackToProjectLibrary(localApi);
        if (!result) return;
        const { showToast } = await import('../components/Toast.jsx');
        const counts = [
          result.projects ? t('messages:fallbackImport.project', { count: result.projects }) : null,
          result.scripts ? t('messages:fallbackImport.script', { count: result.scripts }) : null,
          result.assets ? t('messages:fallbackImport.asset', { count: result.assets }) : null,
          result.templates ? t('messages:fallbackImport.template', { count: result.templates }) : null,
        ].filter(Boolean).join(', ');
        if (result.errors.length === 0 && counts) {
          showToast(t('messages:fallbackImport.imported', { counts }), 'success');
        } else if (result.errors.length > 0) {
          console.error('[recovery] errors:', result.errors);
          showToast(
            t('messages:fallbackImport.importedWithErrors', { counts: counts || t('messages:fallbackImport.nothing'), failed: result.errors.length }),
            'error',
          );
        }
      } catch (recoveryErr) {
        console.error('[recovery] migration crashed:', recoveryErr);
      }
    })();
  } catch (err) {
    // Desktop project library failed.  Drop to the file-based fallback (index in
    // localStorage, content in $APPDATA/file-fallback/) — this gives us a
    // sane degraded mode without hitting the localStorage 5 MB cap.
    const storageReason = err instanceof Error
      ? `${err.name}: ${err.message}`
      : String(err);
    console.error('Desktop project library initialization failed, falling back to file storage:', err);
    try {
      const { createFileFallbackStorage } = await import('./file-fallback-storage.js');
      const fallbackApi = await createFileFallbackStorage();
      Object.assign(api, fallbackApi);
      setCompat('storage', 'Storage', 'fallback',
        'OpenDraft project files', 'File-based fallback (AppData)',
        storageReason);
      useStorageStatusStore.getState().setMode('file-fallback', storageReason);
    } catch (fileErr) {
      // Even the file fallback couldn't initialise (fs plugin disabled,
      // app-data dir not writable).  Drop to localStorage so something
      // works, but flag it loudly via the dialog.
      console.error('File fallback init also failed, dropping to localStorage:', fileErr);
      const { createFallbackStorage } = await import('./fallback-storage.js');
      const fallbackApi = createFallbackStorage();
      Object.assign(api, fallbackApi);
      const reason = `${storageReason}\n\nFile fallback also failed: ${
        fileErr instanceof Error ? fileErr.message : String(fileErr)
      }`;
      setCompat('storage', 'Storage', 'fallback',
        'OpenDraft project files', 'localStorage (browser fallback)',
        reason);
      useStorageStatusStore.getState().setMode('localstorage-fallback', reason);
    }
  }
}
