import { api } from '../services/api.js';
import { authedFetch } from '../services/authedFetch.js';
import { PICTURE_ACCEPT } from '../services/platform.js';
import { getScratchObjectUrl } from '../services/scratchAssets.js';


/**
 * Marks a URL that only `toLoadableUrl` can open, because the bytes live in the
 * scratch store rather than behind any real URL scheme.
 *
 * `resolveImageUrl` has to stay synchronous — every exporter call site depends
 * on that — so a scratch image is named here and opened during the load step
 * that always follows. That keeps all four exporter call sites unchanged.
 */
const SCRATCH_PREFIX = 'scratch:';

/**
 * Resolve an image node's attrs to a URL `loadImageData` can open.
 *
 * Note who the callers are: only the PDF and DOCX exporters, and only ever
 * through `loadImageData`/`loadImageBytes`, which hand the result to
 * `toLoadableUrl`. So a scratch image is ALWAYS named with the sentinel, never
 * with the synchronous `convertFileSrc` URL the editor's `<img>` uses.
 *
 * The scratch reader loads those files directly so an image added before the
 * document has a project can still be included in the export.
 */
export function resolveImageUrl(attrs) {
  if (attrs.assetId && attrs.projectId) {
    try { return api.getAssetUrl(attrs.projectId, attrs.assetId, attrs.filename ?? undefined); } catch { /* fall through */ }
  }
  if (attrs.scratchId) return `${SCRATCH_PREFIX}${attrs.scratchId}`;
  return attrs.src ?? null;
}

/** Fetch a (possibly auth-protected) asset URL as a blob object URL. data:/blob:
 *  URLs are returned as-is. The asset endpoint requires a token, which authedFetch
 *  supplies; an <img src> alone would 401. */
async function toLoadableUrl(url) {
  if (url.startsWith('data:') || url.startsWith('blob:')) return { url, revoke: () => {} };
  if (url.startsWith(SCRATCH_PREFIX)) {
    return getScratchObjectUrl(url.slice(SCRATCH_PREFIX.length));
  }
  return fetchPictureObjectUrl(url, 'export');
}

/**
 * Make an object URL so project pictures can be decoded and drawn to a canvas
 * for PDF and Word exports. Local pictures go through the managed Electron
 * protocol. Web projects use the authenticated API.
 */
export async function fetchPictureObjectUrl(
  url,
  context,
) {
  try {
    const options = { headers: { Accept: PICTURE_ACCEPT } };
    const res = url.startsWith('opendraft-asset://local/')
      ? await fetch(url, { ...options, credentials: 'omit' })
      : await authedFetch(url, options);
    if (!res.ok) {
      console.warn(`[${context}] picture at ${url} could not be loaded: the server answered ${res.status}`);
      return null;
    }
    const blob = await res.blob();
    const obj = URL.createObjectURL(blob);
    return { url: obj, revoke: () => URL.revokeObjectURL(obj) };
  } catch (err) {
    console.warn(`[${context}] picture at ${url} could not be loaded:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Load an image URL into a PNG data URL plus natural dimensions, via a canvas.
 * Fetches with auth so protected asset URLs work; the blob is same-origin so the
 * canvas isn't tainted.
 */
export async function loadImageData(url) {
  const loadable = await toLoadableUrl(url);
  if (!loadable) return null;
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image load failed'));
      img.src = loadable.url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight };
  } catch (err) {
    console.warn(`[export] picture at ${url} could not be decoded:`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    loadable.revoke();
  }
}

/** Raw PNG bytes (for DOCX ImageRun) plus natural dimensions. */
export async function loadImageBytes(url) {
  const d = await loadImageData(url);
  if (!d) return null;
  const b64 = d.dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { data: bytes, width: d.width, height: d.height };
}
