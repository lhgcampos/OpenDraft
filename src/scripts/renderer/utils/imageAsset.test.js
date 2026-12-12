import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';

const actual1 = await import("../services/scratchAssets.js");
const replacement1 = await (() => ({
  getScratchObjectUrl: async () => null,
}))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("../services/scratchAssets.js", { defaultExport: default1, namedExports: named1 });

const actual2 = await import("../services/api.js");
const replacement2 = await (() => ({
  api: { getAssetUrl: (p, a) => `opendraft-asset://local/projects/${p}/assets/${a}` },
}))(async () => actual2);
const { default: default2, ...named2 } = { ...actual2, ...replacement2 };
mock.module("../services/api.js", { defaultExport: default2, namedExports: named2 });

const { resolveImageUrl, fetchPictureObjectUrl, loadImageData } = await import("./imageAsset.js");
const { PICTURE_ACCEPT } = await import("../services/platform.js");

describe('resolveImageUrl', () => {
  it('names a scratch image with the sentinel, never its synchronous URL', () => {
    // The sentinel selects the scratch store.
    expect(resolveImageUrl({ scratchId: 's1' })).toBe('scratch:s1');
  });

  it('uses a project asset URL from the desktop library', () => {
    expect(resolveImageUrl({ assetId: 'a1', projectId: 'p1' }))
      .toBe('opendraft-asset://local/projects/p1/assets/a1');
  });

  it('falls back to an inline data URL, and to nothing at all', () => {
    expect(resolveImageUrl({ src: 'data:image/png;base64,AAA' })).toBe('data:image/png;base64,AAA');
    expect(resolveImageUrl({})).toBeNull();
  });

  it('prefers the project asset over a scratch id when a node carries both', () => {
    // Promotion writes assetId+projectId and clears scratchId, but a document
    // mid-promotion (or restored by undo) can hold both.
    expect(resolveImageUrl({ assetId: 'a1', projectId: 'p1', scratchId: 's1' }))
      .toBe('opendraft-asset://local/projects/p1/assets/a1');
  });
});

describe('fetchPictureObjectUrl', () => {
  let fetchAsset;
  beforeEach(() => {
    fetchAsset = mock.method(globalThis, 'fetch');
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => mock.restoreAll());

  const url = 'opendraft-asset://local/projects/p1/assets/a1';

  it('loads an image through the local asset protocol without credentials', async () => {
    fetchAsset.mock.mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200, headers: { 'Content-Type': 'image/png' },
    }));
    const got = await fetchPictureObjectUrl(url, 'image');
    expect(got?.url).toMatch(/^blob:/);
    got?.revoke();
    const [requested, init] = fetchAsset.mock.calls[0].arguments;
    expect(requested).toBe(url);
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).get('Accept')).toBe(PICTURE_ACCEPT);
  });

  it('skips a legacy remote asset URL without fetching it', async () => {
    expect(await loadImageData('https://example.test/a')).toBeNull();
    expect(fetchAsset.mock.callCount()).toBe(0);
  });

  it('reports why a local asset could not be exported', async () => {
    fetchAsset.mock.mockImplementationOnce(async () => new Response(null, { status: 404 }));
    expect(await loadImageData(url)).toBeNull();
    expect(console.warn.mock.calls.at(-1).arguments[0]).toMatch(/\[export\].*answered 404/);

    fetchAsset.mock.mockImplementationOnce(async () => { throw new Error('asset unavailable'); });
    expect(await fetchPictureObjectUrl(url, 'export')).toBeNull();
    expect(console.warn.mock.calls.at(-1).arguments[1]).toBe('asset unavailable');
  });
});
