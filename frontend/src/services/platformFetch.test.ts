import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformFetch } from './platform';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('network transport by host', () => {
  it('keeps caller headers and bytes on an ordinary web request', async () => {
    vi.stubGlobal('window', {});
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const headers = new Headers({ 'X-Device-Id': 'browser-one' });
    const body = new FormData();
    body.append('file', new Blob([new Uint8Array([137, 80, 78, 71])]), 'pic.png');
    const options = { method: 'PUT', headers, body };
    const url = 'https://example.org/api/projects/pictures';
    expect((await platformFetch(url, options)).status).toBe(204);
    expect(fetch).toHaveBeenCalledWith(url, options);
  });

  it('refuses to transmit a desktop script, even to an explicitly passed address', async () => {
    const invoke = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal('window', { openDraftDesktop: { invoke } });
    vi.stubGlobal('fetch', fetch);
    await expect(platformFetch('https://open-draft.com/api/scripts', {
      method: 'POST',
      body: 'Private draft',
    })).rejects.toThrow('Online services are disabled');
    expect(fetch).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
});
