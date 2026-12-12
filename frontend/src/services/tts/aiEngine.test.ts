import { describe, it, expect, afterEach, vi } from 'vitest';

// Kokoro pulls in a worker; nothing here reaches it.
vi.mock('./kokoroClient', () => ({ kokoroGenerate: vi.fn(), kokoroVoices: vi.fn() }));

import { AiEngine, parseServerVoices } from './aiEngine';

const compatible = {
  aiProvider: 'openai-compatible' as const,
  apiKeys: {},
  openaiModel: 'tts-1',
  elevenlabsModel: '',
  geminiModel: '',
  azureRegion: '',
  // As a writer may well type it.
  compatibleBaseUrl: 'http://127.0.0.1:3900/v1/',
  compatibleModel: 'tts-1',
  compatibleVoices: '',
};

function stubWindow(desktop: boolean) {
  const win: Record<string, unknown> = {};
  if (desktop) win.openDraftDesktop = {};
  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 0 });
  vi.stubGlobal('URL', Object.assign(globalThis.URL, { createObjectURL: () => 'blob:clip' }));
}

afterEach(() => vi.unstubAllGlobals());

describe('parseServerVoices', () => {
  it('shows a cloned voice by its name and keeps its id for the server', () => {
    expect(parseServerVoices([
      { voice_id: '395cafef', id: '395cafef', name: 'My Voice' },
      { voice_id: 'alloy', name: 'Alloy' },
      'af_bella',
      { name: 'Only A Name' },
      null,
      42,
      { id: '' },
    ])).toEqual([
      { id: '395cafef', name: 'My Voice' },
      { id: 'alloy', name: 'Alloy' },
      { id: 'af_bella', name: 'af_bella' },
      { id: 'Only A Name', name: 'Only A Name' },
    ]);
  });

  it('takes nothing from something that is not a list', () => {
    expect(parseServerVoices({ voices: [] })).toEqual([]);
    expect(parseServerVoices(undefined)).toEqual([]);
  });
});

describe('a speech server of the writer\'s own', () => {
  it('blocks a configured speech server in desktop mode', async () => {
    stubWindow(true);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const engine = new AiEngine(compatible);
    await expect(engine.listVoices()).rejects.toThrow('Online services are disabled');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('in a browser, is still fetched by the page', async () => {
    stubWindow(false);
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ voices: ['af_bella'] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const voices = await new AiEngine(compatible).listVoices();
    expect(voices.map((v) => v.name)).toEqual(['af_bella']);
    expect(fetchSpy).toHaveBeenCalledWith('http://127.0.0.1:3900/v1/audio/voices', expect.anything());
  });

  it('says a 403 refused the request, not that the key is wrong, when the key is not the reason', async () => {
    stubWindow(false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      detail: 'Request refused: it came from another website.',
    }), { status: 403 })));
    const engine = new AiEngine(compatible) as unknown as { synthesise(t: string, v: string): Promise<unknown> };
    await expect(engine.synthesise('Hello.', 'openai-compatible:alloy'))
      .rejects.toThrow('The speech server refused the request: Request refused: it came from another website.');
  });

  it('waits out a busy server (429) and tries the line again', async () => {
    stubWindow(false);
    vi.useFakeTimers();
    try {
      const fetch = vi.fn()
        .mockImplementationOnce(() => new Response(null, { status: 429 }))
        .mockImplementationOnce(() => new Response(null, { status: 429 }))
        .mockResolvedValueOnce(new Response(new Uint8Array([7]), { headers: { 'Content-Type': 'audio/mpeg' } }));
      vi.stubGlobal('fetch', fetch);
      const engine = new AiEngine(compatible) as unknown as { synthesise(t: string, v: string): Promise<{ url: string }> };
      const pending = engine.synthesise('Hello.', 'openai-compatible:alloy');
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(pending).resolves.toEqual({ url: 'blob:clip' });
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up on a server that stays busy, and says why', async () => {
    stubWindow(false);
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(() => new Response(JSON.stringify({ detail: 'pool is saturated' }), { status: 429 }));
      vi.stubGlobal('fetch', fetch);
      const engine = new AiEngine(compatible) as unknown as { synthesise(t: string, v: string): Promise<unknown> };
      const pending = engine.synthesise('Hello.', 'openai-compatible:alloy');
      const settled = expect(pending).rejects.toThrow(/pool is saturated/);
      await vi.advanceTimersByTimeAsync(60_000);
      await settled;
      expect(fetch).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry a cloud provider\'s 429, which is a quota', async () => {
    stubWindow(false);
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'quota' } }), { status: 429 }));
    vi.stubGlobal('fetch', fetchSpy);
    const engine = new AiEngine({ ...compatible, aiProvider: 'openai', apiKeys: { openai: 'sk-test' } }) as unknown as {
      synthesise(t: string, v: string): Promise<unknown>;
    };
    await expect(engine.synthesise('Hello.', 'openai:alloy')).rejects.toThrow(/rate limit or quota/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('stops waiting the moment the read is stopped', async () => {
    stubWindow(false);
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => undefined)));
    const ctrl = new AbortController();
    const engine = new AiEngine(compatible) as unknown as {
      synthesise(t: string, v: string, s?: string, signal?: AbortSignal): Promise<unknown>;
    };
    const pending = engine.synthesise('Hello.', 'openai-compatible:alloy', undefined, ctrl.signal);
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
