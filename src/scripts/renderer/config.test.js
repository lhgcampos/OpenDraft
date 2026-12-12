let reload = 0;
const globalDescriptors = new Map();
function setGlobal(key, value) {
  if (!globalDescriptors.has(key)) globalDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
function restoreGlobals() {
  for (const [key, previous] of globalDescriptors) {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  }
  globalDescriptors.clear();
}
const environment = new Map();
function setEnv(key, value) {
  if (!environment.has(key)) environment.set(key, process.env[key]);
  process.env[key] = value;
}
function restoreEnvironment() {
  for (const [key, previous] of environment) {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
  environment.clear();
}
import { afterEach, describe, it } from 'node:test';
import { expect } from 'expect';

afterEach(() => {
  restoreEnvironment();
  restoreGlobals();
  localStorage.clear();
});

describe('service configuration by host', () => {
  it('keeps desktop services disabled even with existing server preferences', async () => {
    setGlobal('window', { openDraft: { platform: 'darwin' } });
    setEnv('OPENDRAFT_API_BASE', 'https://scripts.example.com');
    localStorage.setItem('opendraft:cloudApiUrl', 'https://mine.example.org');
    localStorage.setItem('opendraft:collabServerUrl', 'wss://mine.example.org');
    reload++;
    const { API_BASE, getApiBase, getCollabWsUrl } = await import('./config.js' + '?test=' + reload);
    expect(API_BASE).toBe('');
    expect(getApiBase()).toBe('');
    expect(getCollabWsUrl()).toBe('');
  });

  it('lets web deployments override the API through settings', async () => {
    setEnv('OPENDRAFT_API_BASE', 'https://scripts.example.com');
    localStorage.setItem('opendraft:cloudApiUrl', 'https://mine.example.org');
    reload++;
    const { getApiBase } = await import('./config.js' + '?test=' + reload);
    expect(getApiBase()).toBe('https://mine.example.org/api');
  });

  it('lets the web app use a loopback backend in development', async () => {
    setEnv('OPENDRAFT_API_BASE', 'http://localhost:8008/api');
    reload++;
    const { getApiBase } = await import('./config.js' + '?test=' + reload);
    expect(getApiBase()).toBe('http://localhost:8008/api');
  });
});
