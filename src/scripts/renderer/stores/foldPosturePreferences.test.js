import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setFoldedDevice } from '../test/folded_device_fixture.js';

const key = 'opendraft:viewState';
const readSaved = () => JSON.parse(localStorage.getItem(key));
afterEach(() => localStorage.removeItem(key));

test('keeps one preference for ordinary devices', async t => {
  setFoldedDevice(t, 'ordinary');
  const { useEditorStore: store } = await import('./editorStore.js?ordinary');
  store.getState().setToolbarMode('hidden');
  store.getState().setViewLayout('phone');
  store.getState().followFoldPosture();
  const saved = readSaved();
  assert.equal(saved.toolbarMode, 'hidden');
  assert.equal(saved.viewLayout, 'phone');
  assert.equal(saved.byPosture, undefined);
});

test('restores cover and open preferences independently', async t => {
  const posture = setFoldedDevice(t, 'flat');
  const { useEditorStore: store } = await import('./editorStore.js?postures');
  posture('cover');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'hidden');
  assert.equal(store.getState().viewLayout, 'phone');
  store.getState().setToolbarMode('comfortable');

  posture('flat');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'compact');
  assert.equal(store.getState().viewLayout, 'page');
  store.getState().setViewLayout('page');
  assert.equal(readSaved().byPosture.open.viewLayout, 'page');

  posture('cover');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'comfortable');
  assert.equal(store.getState().viewLayout, 'phone');
  assert.equal(readSaved().toolbarMode, undefined);
  assert.equal(readSaved().viewLayout, undefined);
});

test('seeds a legacy preference for both postures and retains zoom within a posture', async t => {
  localStorage.setItem(key, JSON.stringify({ toolbarMode: 'comfortable', viewLayout: 'page' }));
  const posture = setFoldedDevice(t, 'flat');
  const { useEditorStore: store } = await import('./editorStore.js?legacy');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'comfortable');
  store.getState().setZoomLevel(85);
  store.getState().followFoldPosture();
  assert.equal(store.getState().zoomLevel, 85);

  posture('cover');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'comfortable');
  assert.equal(store.getState().viewLayout, 'page');
  store.getState().setToolbarMode('hidden');
  posture('flat');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'comfortable');
  posture('cover');
  store.getState().followFoldPosture();
  assert.equal(store.getState().toolbarMode, 'hidden');
});
