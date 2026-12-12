import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { collectFoldDiagnostics as collect } from './foldDiagnostics.js';
import { collectDiagnostics, formatReport } from './diagnostics.js';
import { getFoldState, isFoldableDevice } from '../utils/foldPosture.js';

const book = [{ left: 0, top: 0, width: 390, height: 800 }, { left: 410, top: 0, width: 390, height: 800 }];
const saved = Object.fromEntries(['window', 'document', 'navigator', 'DOMRect'].map(name => [
  name, Object.getOwnPropertyDescriptor(globalThis, name),
]));
let classes;
let css;

function assignGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

beforeEach(() => {
  classes = new Set(['wide']);
  css = {};
  assignGlobal('window', {
    innerWidth: 800, innerHeight: 800, devicePixelRatio: 2,
    screen: { width: 800, height: 800 }, matchMedia: () => ({ matches: true }), visualViewport: null,
  });
  assignGlobal('document', { documentElement: {
    classList: { contains: name => classes.has(name) },
    style: { getPropertyValue: name => css[name] ?? '' },
    dir: 'ltr',
  } });
  assignGlobal('navigator', { userAgent: 'Synthetic browser' });
  assignGlobal('DOMRect', class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  });
});

afterEach(() => {
  for (const [name, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

test('reports unsupported browser inputs without confirming a fold device', () => {
  const report = collect();
  assert.equal(report.segmentsSource, 'size-only');
  assert.equal(report.windowSegments.status, 'unsupported');
  assert.deepEqual(report.devicePosture, { status: 'unsupported', value: null });
  assert.equal(report.viewport.visual.status, 'unsupported');
  assert.equal(report.applied.confirmed, false);
  assert.equal(report.applied.posture, 'flat');
});

test('copies only fixed geometry without mutating the browser or confirming the device', t => {
  window.viewport = { segments: book };
  navigator.devicePosture = { type: 'folded' };
  window.dispatchEvent = t.mock.fn();
  window.__opendraftNativeFold = {
    hinge: 'partiallyOpen', angle: 90, division: { x: 470, y: 0, width: 11, height: 669, active: true },
    extra: 'private text',
  };
  window.OpenDraftAndroidFold = { snapshot: () => JSON.stringify({
    version: 1, status: 'available', active: true, confirmed: true,
    webView: { left: 0, top: 0, width: 1600, height: 1600 }, feature: null, script: 'private draft',
  }) };
  const report = collect();
  assert.equal(report.segmentsSource, 'window.viewport.segments');
  assert.deepEqual(report.windowSegments.rects, book);
  assert.equal(report.devicePosture.value, 'folded');
  assert.equal(report.nativeAndroid.confirmed, true);
  assert.deepEqual(report.nativeHinge, {
    status: 'available', hinge: 'partiallyOpen', angle: 90,
    division: { left: 470, top: 0, width: 11, height: 669 }, divisionActive: true,
  });
  assert.doesNotMatch(JSON.stringify(report), /private/);
  assert.equal(isFoldableDevice(), false);
  assert.equal(window.dispatchEvent.mock.callCount(), 0);
  assert.deepEqual(classes, new Set(['wide']));
  assert.deepEqual(css, {});
});

test('prefers an empty modern viewport list to older viewport geometry', () => {
  window.visualViewport = { segments: book, width: 800, height: 400, offsetLeft: 0, offsetTop: 80, scale: 1 };
  assert.equal(collect().segmentsSource, 'visualViewport.segments');
  window.viewport = { segments: [] };
  const report = collect();
  assert.equal(report.segmentsSource, 'window.viewport.segments');
  assert.equal(report.windowSegments.count, 0);
  assert.equal(report.legacySegments.count, 2);
  assert.equal(report.viewport.visual.offsetTop, 80);
  assert.equal(Object.hasOwn(report, 'keyboardOpen'), false);
});

test('captures applied crease position, writing direction and viewport offsets', () => {
  classes.add('foldable');
  classes.add('fold-laptop');
  Object.assign(css, { '--fold-left': '0px', '--fold-top': '390px', '--fold-width': '800px', '--fold-height': '20px' });
  document.documentElement.dir = 'rtl';
  window.visualViewport = { width: 800, height: 300, offsetLeft: 12, offsetTop: 120, scale: 1.5 };
  const report = collect();
  assert.deepEqual(report.applied.crease, { left: 0, top: 390, width: 800, height: 20 });
  assert.equal(report.applied.direction, 'rtl');
  assert.equal(report.applied.posture, 'laptop');
  assert.equal(report.viewport.visual.offsetLeft, 12);
  assert.equal(report.viewport.visual.offsetTop, 120);
  assert.equal(report.viewport.visual.scale, 1.5);
});

test('records unavailable browser API status without copying exceptions', () => {
  Object.defineProperty(window, 'viewport', { get() { throw new Error('private screenplay'); } });
  Object.defineProperty(navigator, 'devicePosture', { get() { throw new Error('private title'); } });
  const report = collect();
  assert.equal(report.windowSegments.status, 'error');
  assert.equal(report.devicePosture.status, 'error');
  assert.equal(report.segmentsSource, 'unreadable');
  assert.doesNotMatch(JSON.stringify(report), /private/);
});

test('bounds copied geometry and discards unrelated properties', () => {
  window.viewport = { segments: Array.from({ length: 100 }, () => ({
    ...book[0], width: Infinity, title: 'private title', toJSON() { throw new Error('Do not serialize browser objects'); },
  })) };
  const report = collect();
  assert.equal(report.windowSegments.status, 'available');
  assert.equal(report.windowSegments.count, 100);
  assert.equal(report.windowSegments.truncated, true);
  assert.equal(report.windowSegments.rects.length, 8);
  assert.equal(report.windowSegments.rects[0].width, null);
  assert.doesNotMatch(JSON.stringify(report), /private/);
  window.viewport = { segments: 'invalid API result' };
  assert.equal(collect().windowSegments.status, 'invalid');
});

test('includes the display snapshot in the existing copy report', async () => {
  window.viewport = { segments: book };
  const report = await collectDiagnostics();
  assert.equal(report.display.windowSegments.count, 2);
  assert.match(formatReport(report), /Display and posture \(browser snapshot\):/);
  assert.match(formatReport(report), /"segmentsSource": "window.viewport.segments"/);
  assert.equal(isFoldableDevice(), false);
});

test('records a confirmed cover screen without treating its size as new evidence', () => {
  window.viewport = { segments: book };
  assert.ok(getFoldState().foldRect);
  window.viewport = { segments: [] };
  window.innerWidth = 390;
  classes = new Set(['phone', 'foldable']);
  const report = collect();
  assert.equal(report.applied.confirmed, true);
  assert.equal(report.applied.foldableClass, true);
  assert.equal(report.applied.size, 'phone');
  assert.equal(report.applied.posture, 'flat');
  assert.equal(report.windowSegments.count, 0);
});
