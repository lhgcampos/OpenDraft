import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { setFoldedDevice } from '../test/folded_device_fixture.js';

const key = 'opendraft:viewState';
const readSaved = () => JSON.parse(localStorage.getItem(key));
beforeEach(() => localStorage.setItem(key, JSON.stringify({ zoomLevel: 78, phoneZoomLevel: 115, viewLayout: 'page' })));
afterEach(() => localStorage.removeItem(key));

test('switches zoom buckets for book reflow while leaving the chosen Page layout', async t => {
  const posture = setFoldedDevice(t, 'flat');
  const { useEditorStore: store } = await import('./editorStore.js?book');
  posture('book');
  store.getState().followFoldPosture();
  assert.equal(store.getState().viewLayout, 'page');
  assert.equal(store.getState().zoomLayout, 'phone');
  assert.equal(store.getState().zoomLevel, 115);
  store.getState().setZoomLevel(135);
  assert.equal(readSaved().zoomLevel, 78);
  assert.equal(readSaved().phoneZoomLevel, 135);

  posture('laptop');
  store.getState().followFoldPosture();
  assert.equal(store.getState().zoomLayout, 'page');
  assert.equal(store.getState().zoomLevel, 78);
  posture('book');
  store.getState().followFoldPosture();
  assert.equal(store.getState().zoomLevel, 135);
});

test('loads the phone zoom on first launch in book posture', async t => {
  setFoldedDevice(t, 'book');
  const { useEditorStore: store } = await import('./editorStore.js?launch-book');
  assert.equal(store.getState().viewLayout, 'page');
  assert.equal(store.getState().zoomLayout, 'phone');
  assert.equal(store.getState().zoomLevel, 115);
  store.getState().setViewLayout('phone');
  store.getState().setViewLayout('page');
  assert.equal(store.getState().zoomLevel, 115);
  assert.equal(readSaved().zoomLevel, 78);
});
