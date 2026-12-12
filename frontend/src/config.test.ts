import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('service configuration by host', () => {
  it('keeps desktop services disabled even with existing server preferences', async () => {
    vi.stubGlobal('window', { openDraftDesktop: { platform: 'darwin' } });
    vi.stubEnv('VITE_API_BASE', 'https://scripts.example.com');
    localStorage.setItem('opendraft:cloudApiUrl', 'https://mine.example.org');
    localStorage.setItem('opendraft:collabServerUrl', 'wss://mine.example.org');
    vi.resetModules();
    const { API_BASE, getApiBase, getCollabWsUrl } = await import('./config');
    expect(API_BASE).toBe('');
    expect(getApiBase()).toBe('');
    expect(getCollabWsUrl()).toBe('');
  });

  it('lets web deployments override the API through settings', async () => {
    vi.stubEnv('VITE_API_BASE', 'https://scripts.example.com');
    localStorage.setItem('opendraft:cloudApiUrl', 'https://mine.example.org');
    vi.resetModules();
    const { getApiBase } = await import('./config');
    expect(getApiBase()).toBe('https://mine.example.org/api');
  });

  it('lets the web app use a loopback backend in development', async () => {
    vi.stubEnv('VITE_API_BASE', 'http://localhost:8008/api');
    vi.resetModules();
    const { getApiBase } = await import('./config');
    expect(getApiBase()).toBe('http://localhost:8008/api');
  });
});
