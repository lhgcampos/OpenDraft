import { api } from './api.js';
import { collectScratchIds } from '../utils/scratchRefs.js';
import { getScratchBytes, getScratchMeta, putScratchAssetWithId } from './scratchAssets.js';

/** Default ceiling on embedded image bytes per snapshot. */
export const DEFAULT_ASSET_CAP_BYTES = 25 * 1024 * 1024;


function addRef(out, id, filename) {
  if (typeof id !== 'string' || !id) return;
  if (out.has(id)) return;
  out.set(id, { id, filename: typeof filename === 'string' && filename ? filename : id });
}

/**
 * Every asset the payload references: inline screenplay images, title-page
 * images, and character-profile images.
 */
export function collectAssetRefs(content) {
  const out = new Map();
  if (!content) return [];

  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    const attrs = node.attrs ;
    if (attrs) addRef(out, attrs.assetId, attrs.filename);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(content );

  // Character profiles keep their portraits as the same asset rows.
  const profiles = content._characterProfiles;
  if (Array.isArray(profiles)) {
    for (const p of profiles) {
      const images = (p )?.images;
      if (!Array.isArray(images)) continue;
      for (const img of images) {
        if (typeof img === 'string') addRef(out, img, undefined);
        else if (img && typeof img === 'object') {
          const rec = img ;
          addRef(out, rec.assetId ?? rec.id, rec.filename);
        }
      }
    }
  }

  return Array.from(out.values());
}

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000; // chunked so a large image can't blow the call stack
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}


/**
 * The client's asset-byte reader, bound to it — or null when the client has
 * none. Only local storage (desktop, iOS, Android) can hand back raw bytes; the
 * HTTP and cloud clients serve assets by URL only.
 */
export function assetBytesReader(client = api) {
  const fn = (client ).getAssetBytes;
  return typeof fn === 'function' ? (p, a) => fn.call(client, p, a) : null;
}

export function mimeFor(filename) {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

/**
 * Read and base64-encode the referenced assets, stopping at `capBytes`.
 *
 * An asset that fails to read (deleted from disk, permissions) is skipped and
 * marks the result truncated — a snapshot missing one image is far better than
 * no snapshot at all.
 */
export async function packAssets(
  projectId,
  refs,
  capBytes = DEFAULT_ASSET_CAP_BYTES,
) {
  const assets = [];
  let total = 0;
  let truncated = false;

  const getBytes = assetBytesReader(api);
  if (!getBytes) {
    return { assets: [], truncated: refs.length > 0 };
  }

  for (const ref of refs) {
    try {
      const bytes = await getBytes(projectId, ref.id);
      if (total + bytes.byteLength > capBytes) {
        truncated = true;
        break;
      }
      total += bytes.byteLength;
      assets.push({
        id: ref.id,
        filename: ref.filename,
        mime_type: mimeFor(ref.filename),
        data_base64: toBase64(bytes),
      });
    } catch (err) {
      console.warn('[backup] could not read asset', ref.id, err);
      truncated = true;
    }
  }

  return { assets, truncated };
}

/**
 * Pack the images of a document that has no project.
 *
 * Such a document keeps its images in the scratch store, so `collectAssetRefs`
 * — which only knows about project assets — finds nothing, and `packAssets`
 * has no project to read from. Without this, exporting or backing up an unsaved
 * screenplay would produce a file with every image missing, where it used to
 * carry them (badly) as base64 inside the document itself.
 *
 * Note the ids are the SCRATCH ids, and `unpackScratchAssets` puts them back
 * under the same ones — that is what makes the document's `scratchId`
 * references still resolve after a round trip.
 */
export async function packScratchAssets(
  content,
  capBytes = DEFAULT_ASSET_CAP_BYTES,
) {
  const ids = Array.from(collectScratchIds(content));
  if (!ids.length) return { assets: [], truncated: false };

  const assets = [];
  let total = 0;
  let truncated = false;

  for (const id of ids) {
    try {
      const bytes = await getScratchBytes(id);
      if (!bytes) { truncated = true; continue; }
      if (total + bytes.byteLength > capBytes) { truncated = true; break; }
      total += bytes.byteLength;
      const meta = getScratchMeta(id);
      const filename = meta?.filename || id;
      assets.push({
        id,
        filename,
        mime_type: meta?.mimeType || mimeFor(filename),
        data_base64: toBase64(bytes),
      });
    } catch (err) {
      console.warn('[backup] could not read scratch image', id, err);
      truncated = true;
    }
  }

  return { assets, truncated };
}

/**
 * Put packed images back into the scratch store under their original ids, for a
 * document being restored or imported without a project.
 */
export async function unpackScratchAssets(assets) {
  if (!assets.length) return 0;
  let restored = 0;
  for (const asset of assets) {
    try {
      const bytes = fromBase64(asset.data_base64);
      const blob = new Blob([bytes ], { type: asset.mime_type });
      const meta = await putScratchAssetWithId(asset.id, blob, asset.filename);
      if (meta) restored++;
    } catch (err) {
      console.warn('[backup] could not restore scratch image', asset.id, err);
    }
  }
  return restored;
}

/**
 * Write embedded assets back into the project, preserving their ids so the
 * restored document's references still resolve. Failures are logged, not
 * thrown: a restored script with a missing image beats a failed restore.
 */
export async function unpackAssets(projectId, assets) {
  const importAsset = (api

).importAsset;
  if (typeof importAsset !== 'function' || assets.length === 0) return 0;

  let restored = 0;
  for (const asset of assets) {
    try {
      await importAsset.call(api, projectId, {
        id: asset.id,
        filename: asset.filename,
        mime_type: asset.mime_type,
        bytes: fromBase64(asset.data_base64),
      });
      restored++;
    } catch (err) {
      console.warn('[backup] could not restore asset', asset.id, err);
    }
  }
  return restored;
}
