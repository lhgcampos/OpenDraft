import { prepareScriptWrite } from '../utils/reviewSave.js';
/**
 * cloudApi — the subset of `api` that ALWAYS talks to the remote Python
 * backend over HTTP, regardless of platform.
 *
 * On Electron, the main `api` object is swapped to the project library by initStorage().
 * Cloud-origin scripts need the network path even on Tauri, so they go through
 * this module instead. Authentication uses the same collab JWT from
 * useSettingsStore — if the user is not signed in, requests return 401 and
 * the global AuthGate opens the login dialog.
 */

import { getApiBase } from '../config.js';
import { authedFetch } from './authedFetch.js';
import { getDeviceId } from './deviceId.js';
import { ApiError, handleNonOkResponse } from './api.js';

import { t } from '../i18n/index.js';

const notConfigured = () => t('messages:cloud.notConfigured');

/** The cloud could not be reached, or its answer could not be read: a failure another try may fix. */
export class CloudUnreachable extends Error {}

/** Read a response body. A connection dropped mid-body, or a body that is not
 * what was asked for, is the network's doing, never this device's. */
async function readBody(read) {
  try {
    return await read();
  } catch {
    throw new CloudUnreachable(t('messages:cloud.invalidResponse'));
  }
}


async function request(path, options, scope) {
  const base = scope?.base ?? getApiBase();
  if (!base) throw new Error(notConfigured());
  const headers = {
    'Content-Type': 'application/json',
    // Lets the server's activity log say which device made a change.
    'X-Device-Id': getDeviceId(),
    ...(options?.headers ),
  };
  let res;
  try {
    res = await authedFetch(`${base}${path}`, { ...options, headers }, scope?.isCurrent);
  } catch (err) {
    // fetch() throws TypeError on network failure / DNS / CORS, and WebKit
    // throws "The string did not match the expected pattern" if the URL ends
    // up malformed (e.g. opaque-origin Tauri schemes). Surface a single clean
    // message so the user sees something actionable instead of either raw text.
    const detail = err instanceof Error ? err.message : String(err);
    throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail }));
  }
  if (scope && !scope.isCurrent()) throw new CloudUnreachable('Cloud account or server changed');
  // Background uploads own their status and must not open a global login
  // prompt while the writer is editing a local script.
  if (!res.ok && (path.endsWith('/offline-content') || path.includes('/device-sync/') || path.includes('/device-scripts/')
    || path.includes('/projects/sync-'))) {
    throw new ApiError(res.status, await res.json().catch(() => null), `Cloud API: ${res.status}`);
  }
  if (!res.ok) {
    try {
      await handleNonOkResponse(res, 'Cloud API', scope?.isCurrent);
    } catch (err) {
      // Anything but the server's answer (the account changed while it was read)
      // says nothing about the request itself.
      if (err instanceof ApiError) throw err;
      throw new CloudUnreachable(err instanceof Error ? err.message : String(err));
    }
  }
  return readBody(() => res.json() );
}

export const cloudApi = {
  listProjects: (scope) =>
    request('/projects/', undefined, scope).then((r) => r.projects),

  createProject: (name) =>
    request('/projects/', { method: 'POST', body: JSON.stringify({ name }) }),

  ensureDeviceProject: (bindingId, name, scope) =>
    request(`/projects/device-sync/${bindingId}`, {
      method: 'PUT', body: JSON.stringify({ name }),
    }, scope),

  ensureDeviceScript: (projectId, scriptId,
    data, scope) =>
    request(`/projects/${projectId}/device-scripts/${scriptId}`, {
      method: 'PUT', body: JSON.stringify(data),
    }, scope),

  getProject: (id, scope) => request(`/projects/${id}`, undefined, scope),

  /** Join the live session a shared script is edited in. */
  joinLiveScript: (projectId, scriptId) =>
    request(`/projects/${encodeURIComponent(projectId)}/scripts/${encodeURIComponent(scriptId)}/join`, {
      method: 'POST',
    }),

  updateProject: (
    id,
    data,
    scope,
  ) => request(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }, scope),

  /** The whole location list and its revision (device project sync). */
  readLocationList: (projectId, scope) =>
    request(`/projects/${projectId}/location-list`, undefined, scope),

  /** Replace the location list if it is still at `revision`; 412 when it moved on. */
  replaceLocationList: (projectId, locations, revision, scope) =>
    request(`/projects/${projectId}/location-list`, {
      method: 'PUT', body: JSON.stringify({ locations, expected_revision: revision }),
    }, scope),

  listAssets: (projectId, scope) =>
    request(
      `/projects/${projectId}/assets/`, undefined, scope).then(r => r.assets ?? []),

  /** An asset's bytes, for bringing a picture onto the device. */
  downloadAsset: async (projectId, assetId, scope) => {
    let res;
    try {
      res = await authedFetch(`${scope.base}/projects/${projectId}/assets/${assetId}`, {
        // octet-stream also gives the desktop and mobile apps the longer
        // budget a picture needs (platformFetch).
        headers: { 'X-Device-Id': getDeviceId(), Accept: 'application/octet-stream, */*' },
      }, scope.isCurrent);
    } catch (err) {
      throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail: err instanceof Error ? err.message : String(err) }));
    }
    if (!res.ok) throw new ApiError(res.status, null, `Cloud asset: ${res.status}`);
    return new Uint8Array(await readBody(() => res.arrayBuffer()));
  },

  /** Store a device asset in the cloud under the same id (idempotent). */
  putDeviceAsset: async (projectId, assetId, bytes, name, mime,
    scope) => {
    const form = new FormData();
    form.append('file', new Blob([bytes ], { type: mime || 'application/octet-stream' }), name || assetId);
    let res;
    try {
      res = await authedFetch(`${scope.base}/projects/${projectId}/device-assets/${encodeURIComponent(assetId)}`, {
        method: 'PUT', body: form, headers: { 'X-Device-Id': getDeviceId() },
      }, scope.isCurrent);
    } catch (err) {
      throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail: err instanceof Error ? err.message : String(err) }));
    }
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null), `Cloud asset: ${res.status}`);
    return readBody(() => res.json() );
  },

  /** Whether a batch of new files fits the account's limits, before any is
   *  written. Over a limit it rejects with the usual 402 (quota dialog shown). */
  checkAdditions: (plan, scope) =>
    request('/account/check-additions', { method: 'POST', body: JSON.stringify(plan) }, scope),

  deleteProject: (id, scope) =>
    request(`/projects/${id}`, { method: 'DELETE' }, scope),

  reorderProjects: (items) =>
    request('/projects/reorder', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  listScripts: (projectId, includePreview = false, scope) =>
    request(
      `/projects/${projectId}/scripts/${includePreview ? '?include_preview=true' : ''}`, undefined, scope,
    ),

  createScript: (projectId, data, scope) =>
    request(`/projects/${projectId}/scripts/`, {
      method: 'POST',
      body: JSON.stringify(prepareScriptWrite(data)),
    }, scope),

  getScript: (projectId, scriptId, scope) =>
    request(`/projects/${projectId}/scripts/${scriptId}`, undefined, scope),

  uploadOfflineScript: (projectId, scriptId, content,
    revision, scope) =>
    request(`/projects/${projectId}/scripts/${scriptId}/offline-content`, {
      method: 'PUT',
      body: JSON.stringify({ content, expected_content_revision: revision }),
    }, scope),

  saveScript: (
    projectId,
    scriptId,
    data


,
    scope,
  ) =>
    request(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'PUT',
      body: JSON.stringify(prepareScriptWrite(data)),
    }, scope),

  deleteScript: (projectId, scriptId, scope) =>
    request(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'DELETE',
    }, scope),

  reorderScripts: (
    projectId,
    items,
  ) =>
    request(`/projects/${projectId}/scripts/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  /**
   * Assets.
   *
   * Cloud had no asset methods at all, which only went unnoticed because a
   * project-less document carried its images as base64 inside the document and
   * they rode along with the script body. Now that images are stored by
   * reference, saving to the cloud has to be able to take the bytes with it —
   * otherwise every image in a cloud-saved script resolves on the authoring
   * machine and nowhere else.
   */
  uploadAsset: async (projectId, file, tags = []) => {
    const base = getApiBase();
    if (!base) throw new Error(notConfigured());
    const formData = new FormData();
    formData.append('file', file);
    if (tags.length) formData.append('tags', tags.join(','));
    // Multipart — do NOT set Content-Type; the browser adds the boundary.
    const res = await authedFetch(`${base}/projects/${projectId}/assets/upload`, {
      method: 'POST',
      body: formData,
      headers: { 'X-Device-Id': getDeviceId() },
    });
    if (!res.ok) await handleNonOkResponse(res, 'Cloud upload');
    return readBody(() => res.json());
  },

  getAssetUrl: (projectId, assetId, _filename) => {
    const base = getApiBase();
    if (!base) throw new Error(notConfigured());
    return `${base}/projects/${projectId}/assets/${assetId}`;
  },
};
