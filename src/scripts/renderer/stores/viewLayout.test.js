let reload = 0;
import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect } from 'expect';

const VIEW_STATE_KEY = 'opendraft:viewState';

/** Rehydrate desktop editor preferences at a chosen window width. */
async function freshStore(narrow = false) {
  reload++;
  window.screen = { width: narrow ? 375 : 1280, height: 900 };
  globalThis.matchMedia = () => ({ matches: narrow });
  const { useEditorStore } = await import('./editorStore.js' + '?test=' + reload);
  return useEditorStore;
}

const saved = () => JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');

beforeEach(() => localStorage.clear());
afterEach(() => { delete window.screen; delete globalThis.matchMedia; });

describe('viewLayout', () => {
  it('keeps the page layout in a narrow desktop window', async () => {
    const store = await freshStore(true);
    expect(store.getState().viewLayout).toBe('page');
  });

  it('starts on the page everywhere else', async () => {
    const store = await freshStore(false);
    expect(store.getState().viewLayout).toBe('page');
  });

  it('remembers the reflow layout from older preferences', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ viewLayout: 'phone' }));
    const store = await freshStore();
    expect(store.getState().viewLayout).toBe('phone');
  });

  it('writes the choice to the view state', async () => {
    const store = await freshStore(true);
    store.getState().setViewLayout('phone');
    expect(saved()).toMatchObject({ viewLayout: 'phone' });
  });

  it('remembers the speed view', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ viewLayout: 'speed' }));
    const store = await freshStore(false);
    expect(store.getState().viewLayout).toBe('speed');
  });

  it('writes the speed choice to the view state', async () => {
    const store = await freshStore(false);
    store.getState().setViewLayout('speed');
    expect(saved()).toMatchObject({ viewLayout: 'speed' });
  });

  it('opens the speed view at its own zoom, or the page zoom when it has none', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 75, phoneZoomLevel: 130, speedZoomLevel: 90 }));
    let store = await freshStore(false);
    store.getState().setViewLayout('speed');
    expect(store.getState().zoomLevel).toBe(90);

    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 75, phoneZoomLevel: 130 }));
    store = await freshStore(false);
    store.getState().setViewLayout('speed');
    expect(store.getState().zoomLevel).toBe(75);
  });

  it('saves the speed zoom apart from the page and phone zooms', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 80, phoneZoomLevel: 130 }));
    const store = await freshStore(false);
    store.getState().setViewLayout('speed');
    store.getState().setZoomLevel(95);
    expect(saved()).toMatchObject({ speedZoomLevel: 95, zoomLevel: 80, phoneZoomLevel: 130 });

    store.getState().setViewLayout('page');
    expect(store.getState().zoomLevel).toBe(80);
    store.getState().setViewLayout('speed');
    expect(store.getState().zoomLevel).toBe(95);
  });

  it('opens the phone view at full-size text, whatever the page view was fitted to', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 50 }));
    const store = await freshStore();
    store.getState().setViewLayout('phone');
    expect(store.getState().zoomLevel).toBe(100);
  });

  it('keeps each layout\'s zoom apart', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 80 }));
    const store = await freshStore();

    store.getState().setViewLayout('phone');
    store.getState().setZoomLevel(130);
    expect(saved()).toMatchObject({ phoneZoomLevel: 130, zoomLevel: 80 });

    store.getState().setViewLayout('page');
    expect(store.getState().zoomLevel).toBe(80);

    store.getState().setZoomLevel(90);
    store.getState().setViewLayout('phone');
    expect(store.getState().zoomLevel).toBe(130);
    expect(saved()).toMatchObject({ phoneZoomLevel: 130, zoomLevel: 90 });
  });

  it('leaves the desktop zoom exactly where it was', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ zoomLevel: 125 }));
    const store = await freshStore(false);
    expect(store.getState().zoomLevel).toBe(125);
    store.getState().setZoomLevel(150);
    expect(saved()).toMatchObject({ zoomLevel: 150 });
    expect(saved().phoneZoomLevel).toBeUndefined();
  });
});
