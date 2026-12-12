import { onlineServicesEnabled } from './services/onlinePolicy';

const STORAGE_KEY_CLOUD_API = 'opendraft:cloudApiUrl';

function loadStoredCloudApi(): string {
  try {
    return localStorage.getItem(STORAGE_KEY_CLOUD_API) || '';
  } catch {
    return '';
  }
}

/**
 * Accept either a server root (https://host) or a full API root
 * (https://host/api) from settings/env and always return the /api form.
 * Without this, a user who pastes their server URL without the /api suffix
 * gets 405s on every /auth/* call (FastAPI mounts auth at /api/auth).
 */
function normalizeApiBase(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function computeApiBase(): string {
  if (!onlineServicesEnabled()) return '';
  const stored = loadStoredCloudApi();
  if (stored) return normalizeApiBase(stored);
  const env = import.meta.env.VITE_API_BASE;
  if (env) return normalizeApiBase(String(env));
  const origin = window.location.origin;
  const validOrigin = origin && origin !== 'null';
  const isDev = window.location.port === '5173';
  if (isDev) return `http://${window.location.hostname}:8008/api`;
  if (validOrigin) return `${origin}/api`;
  return 'https://open-draft.com/api';
}

/**
 * Live readback of the configured cloud API base. Re-reads localStorage on
 * every call so a Settings change takes effect without reloading the page.
 * Callers that need the URL should prefer this over the cached `API_BASE`
 * constant — the constant remains for backward compatibility with code paths
 * that capture the value once at startup.
 */
export function getApiBase(): string {
  return computeApiBase();
}

export const API_BASE: string = computeApiBase();

/** Server root without the /api suffix (used for asset URLs, etc.) */
export const SERVER_BASE: string = API_BASE.replace(/\/api$/, '');

/** WebSocket URL for the Hocuspocus collaboration server.
 *  Reads from localStorage (settings store) first, then falls back
 *  to the VITE env var, then to the default.
 */
const DEFAULT_COLLAB_WS = 'wss://collab.open-draft.com';
export function getCollabWsUrl(): string {
  if (!onlineServicesEnabled()) return '';
  const stored = localStorage.getItem('opendraft:collabServerUrl');
  if (stored) return stored;
  return import.meta.env.VITE_COLLAB_WS_URL || DEFAULT_COLLAB_WS;
}


/**
 * Get the URL for an asset.
 *
 * On web this returns the backend HTTP URL (synchronous).
 * In the desktop app this returns a convertFileSrc() URL pointing
 * to the local file on disk (async because it needs path APIs).
 *
 * `filename` is the stored filename from the asset record — required in
 * the desktop app.  On web it is ignored.
 */
export function getAssetUrlSync(
  projectId: string,
  assetId: string,
): string {
  // Web — use the HTTP backend
  return `${SERVER_BASE}/api/projects/${projectId}/assets/${assetId}`;
}

export async function getAssetUrl(
  projectId: string,
  assetId: string,
  filename?: string,
): Promise<string> {
  const { isNativeApp } = await import('./services/platform');
  if (isNativeApp()) {
    const { convertFileSrc } = await import('./desktop/bridge');
    const { appDataDir } = await import('./desktop/paths');
    const base = await appDataDir();
    const filePath = `${base}/assets/${projectId}/${filename || assetId}`;
    return convertFileSrc(filePath);
  }
  return getAssetUrlSync(projectId, assetId);
}
