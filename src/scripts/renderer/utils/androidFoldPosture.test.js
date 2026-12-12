import { format as formatTestName } from 'node:util';
let testRun = 0;
import { setBrowserGlobal, restoreBrowserGlobals } from '../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';
import { ANDROID_FOLD_CHANGE_EVENT, androidFoldGeometry, readAndroidFoldSnapshot, } from "./androidFoldPosture.js";

const snapshot = () => ({ version: 1, status: 'available', active: true, confirmed: true,
  webView: { left: 20, top: 40, width: 1600, height: 1600 },
  feature: { left: 800, top: 0, width: 40, height: 1680, orientation: 'vertical', folded: true } });
let raw;
let win;

beforeEach(() => {
  setBrowserGlobal('DOMRect', class {
    x; y; width; height;
    constructor(x, y, width, height) { this.x = x; this.y = y; this.width = width; this.height = height; }
    toJSON() { return { x: this.x, y: this.y, width: this.width, height: this.height }; }
  });
  raw = JSON.stringify(snapshot());
  win = Object.assign(new EventTarget(), { innerWidth: 800, innerHeight: 800,
    matchMedia: () => ({ matches: true }), OpenDraftAndroidFold: { snapshot: spies.fn(() => raw) } }) ;
  setBrowserGlobal('window', win);
  setBrowserGlobal('navigator', {});
});
afterEach(() => { restoreBrowserGlobals(); mock.timers.reset(); });

describe('Android fold geometry', () => {
  it('translates window offsets and scales physical pixels to CSS without assuming density', () => {
    const result = androidFoldGeometry(snapshot(), 800, 800);
    expect(result.fold).toBe('book');
    expect(result.foldRect?.toJSON()).toMatchObject({ x: 390, y: 0, width: 20, height: 800 });
    expect(androidFoldGeometry(snapshot(), 400, 400).foldRect?.x).toBe(195);
  });
  it('maps a zero-height horizontal crease and distinguishes flat from half-open', () => {
    const s = snapshot();
    s.feature = { left: 0, top: 840, width: 1680, height: 0, orientation: 'horizontal', folded: true };
    expect(androidFoldGeometry(s, 800, 800)).toMatchObject({ fold: 'laptop', foldRect: { y: 400, height: 0 } });
    s.feature.folded = false;
    expect(androidFoldGeometry(s, 800, 800)).toMatchObject({ fold: 'flat', foldRect: { y: 400 } });
  });
  it('does not split a WebView confined to one side, or a partial cross-axis feature', () => {
    const s = snapshot();
    s.webView.width = 700;
    expect(androidFoldGeometry(s, 350, 800).foldRect).toBeNull();
    s.webView.width = 1600;
    s.feature.height = 800;
    expect(androidFoldGeometry(s, 800, 800).foldRect).toBeNull();
  });
  for (const row of ['pending', 'unavailable']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('ignores stale geometry while %s').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (status => {
    const s = snapshot(); s.status = status;
    expect(androidFoldGeometry(s, 800, 800).foldRect).toBeNull();
  })(...values));
};
  it('handles stopped, unmeasured, unconfirmed and cover snapshots', () => {
    for (const change of [{ active: false }, { confirmed: false }, { feature: null }, { webView: { ...snapshot().webView, width: 0 } }]) {
      expect(androidFoldGeometry({ ...snapshot(), ...change }, 800, 800)).toEqual({ fold: 'flat', foldRect: null });
    }
  });
});

describe('read-only native protocol', () => {
  it('copies only the fixed geometry fields', () => {
    raw = JSON.stringify({ ...snapshot(), secret: 'synthetic title', feature: { ...snapshot().feature, secret: 'draft' } });
    expect(readAndroidFoldSnapshot()).toEqual(snapshot());
    expect(win.OpenDraftAndroidFold.snapshot).toHaveBeenCalledTimes(1);
  });
  for (const row of [null, '', 'invalid JSON', '{}', JSON.stringify({ ...snapshot(), version: 2 }),
    JSON.stringify({ ...snapshot(), active: 'true' }), JSON.stringify({ ...snapshot(), confirmed: 1 }),
    JSON.stringify({ ...snapshot(), webView: { ...snapshot().webView, width: -1 } }),
    JSON.stringify({ ...snapshot(), feature: { ...snapshot().feature, orientation: 'diagonal' } }),
    JSON.stringify({ ...snapshot(), feature: { ...snapshot().feature, width: null } }), ' '.repeat(2049),
  ]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('ignores unsupported or malformed snapshots: %j').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (value => {
    raw = value;
    expect(readAndroidFoldSnapshot()).toBeNull();
  })(...values));
};
  it('handles throwing or missing native interfaces', () => {
    win.OpenDraftAndroidFold.snapshot.mockImplementation(() => { throw new Error('private detail'); });
    expect(readAndroidFoldSnapshot()).toBeNull();
    setBrowserGlobal('window', {});
    expect(readAndroidFoldSnapshot()).toBeNull();
  });
});

describe('detector integration', () => {
  beforeEach(() => testRun++);
  it('uses native geometry without browser segment/posture APIs', async () => {
    const { getFoldState, isFoldableDevice } = await import(`./foldPosture.js?test-run=${testRun}`);
    expect(getFoldState()).toMatchObject({ fold: 'book', foldRect: { x: 390, width: 20 } });
    expect(isFoldableDevice()).toBe(true);
  });
  it('keeps valid browser geometry ahead of native geometry', async () => {
    Object.assign(win, { viewport: { segments: [{ left: 0, top: 0, width: 800, height: 390 }, { left: 0, top: 410, width: 800, height: 390 }] } });
    setBrowserGlobal('navigator', { devicePosture: { type: 'folded' } });
    expect((await import(`./foldPosture.js?test-run=${testRun}`)).getFoldState().fold).toBe('laptop');
  });
  it('uses native half-open evidence when only browser segments are exposed', async () => {
    Object.assign(win, { viewport: { segments: [{ left: 0, top: 0, width: 800, height: 390 }, { left: 0, top: 410, width: 800, height: 390 }] } });
    expect((await import(`./foldPosture.js?test-run=${testRun}`)).getFoldState().fold).toBe('laptop');
  });
  it('falls back to native when a browser API getter throws', async () => {
    Object.defineProperty(win, 'viewport', { get() { throw new Error('unsupported'); } });
    expect((await import(`./foldPosture.js?test-run=${testRun}`)).getFoldState().fold).toBe('book');
  });
  it('does not identify a cold cover or ordinary phone from an empty native result', async () => {
    raw = JSON.stringify({ ...snapshot(), confirmed: false, feature: null });
    const detector = await import(`./foldPosture.js?test-run=${testRun}`);
    expect(detector.getFoldState().foldRect).toBeNull();
    expect(detector.isFoldableDevice()).toBe(false);
  });
  it('retains Activity evidence on the cover but resets with an unconfirmed new Activity', async () => {
    raw = JSON.stringify({ ...snapshot(), feature: null });
    const detector = await import(`./foldPosture.js?test-run=${testRun}`);
    expect(detector.getFoldState().foldRect).toBeNull();
    expect(detector.isFoldableDevice()).toBe(true);
    testRun++; raw = JSON.stringify({ ...snapshot(), confirmed: false, feature: null });
    const next = await import(`./foldPosture.js?test-run=${testRun}`); next.getFoldState();
    expect(next.isFoldableDevice()).toBe(false);
  });
  it('debounces native events, captures before reflow and cleans up its listener/timer', async () => {
    mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
    setBrowserGlobal('document', { documentElement: { classList: { toggle: spies.fn() }, style: { setProperty: spies.fn() } } });
    const { watchFoldPosture } = await import(`./foldPosture.js?test-run=${testRun}`);
    const changed = spies.fn();
    const stop = watchFoldPosture(changed);
    raw = JSON.stringify({ ...snapshot(), feature: null });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(149);
    expect(changed).toHaveBeenCalledTimes(1);
    mock.timers.tick(1);
    expect(changed).toHaveBeenLastCalledWith({ size: 'wide', fold: 'flat', foldRect: null });
    raw = JSON.stringify(snapshot());
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT)); stop(); mock.timers.runAll();
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT)); mock.timers.runAll();
    expect(changed).toHaveBeenCalledTimes(2);
  });
  it('refreshes the cached snapshot on foregrounding and removes that subscription', async () => {
    mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
    const doc = Object.assign(new EventTarget(), { documentElement: { classList: { toggle: spies.fn() }, style: { setProperty: spies.fn() } } });
    setBrowserGlobal('document', doc);
    const { watchFoldPosture } = await import(`./foldPosture.js?test-run=${testRun}`);
    const changed = spies.fn();
    const stop = watchFoldPosture(changed);
    raw = JSON.stringify({ ...snapshot(), feature: null });
    doc.dispatchEvent(new Event('visibilitychange')); mock.timers.tick(150);
    expect(changed).toHaveBeenLastCalledWith({ size: 'wide', fold: 'flat', foldRect: null });
    stop(); raw = JSON.stringify(snapshot());
    doc.dispatchEvent(new Event('visibilitychange')); mock.timers.runAll();
    expect(changed).toHaveBeenCalledTimes(2);
  });
  for (const row of ['book', 'laptop']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('keeps %s layout and preferences through stop/pending until fresh geometry arrives').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (async posture => {
    mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
    const value = snapshot();
    if (posture === 'laptop') value.feature = {
      left: 0, top: 840, width: 1680, height: 0, orientation: 'horizontal', folded: true,
    };
    raw = JSON.stringify(value);
    const toggle = spies.fn();
    setBrowserGlobal('document', { documentElement: { classList: { toggle }, style: { setProperty: spies.fn() } } });
    const detector = await import(`./foldPosture.js?test-run=${testRun}`);
    const changed = spies.fn();
    const before = spies.fn();
    win.addEventListener(detector.FOLD_WILL_CHANGE_EVENT, before);
    const stop = detector.watchFoldPosture(changed);
    const initial = detector.getFoldState();
    expect(initial.fold).toBe(posture);
    const appliedClasses = toggle.mock.calls.length;
    for (const active of [false, true]) {
      raw = JSON.stringify({ ...value, active, status: 'pending', feature: null });
      Object.assign(win, { innerWidth: 400, innerHeight: 700 });
      win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
      mock.timers.tick(500);
      expect(detector.getFoldState()).toEqual(initial);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(before).toHaveBeenCalledTimes(1);
      expect(toggle).toHaveBeenCalledTimes(appliedClasses);
    }
    raw = JSON.stringify({ ...value, feature: null });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(150);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(detector.getFoldState()).toEqual({ size: 'phone', fold: 'flat', foldRect: null });
    stop();
  })(...values));
};
  it('releases a timed-out pending hold, follows resizes and recovers on a late layout', async () => {
    mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
    setBrowserGlobal('document', { documentElement: { classList: { toggle: spies.fn() }, style: { setProperty: spies.fn() } } });
    const detector = await import(`./foldPosture.js?test-run=${testRun}`);
    const changed = spies.fn();
    const stop = detector.watchFoldPosture(changed);
    const initial = detector.getFoldState();
    raw = JSON.stringify({ ...snapshot(), status: 'pending', feature: null });
    Object.assign(win, { innerWidth: 400, innerHeight: 700 });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(150);
    expect(detector.getFoldState()).toEqual(initial);
    expect(changed).toHaveBeenCalledTimes(1);
    // The native watchdog publishes unavailable if the registration stays silent.
    raw = JSON.stringify({ ...snapshot(), status: 'unavailable', feature: null });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(150);
    expect(detector.getFoldState()).toEqual({ size: 'phone', fold: 'flat', foldRect: null });
    expect(detector.isFoldableDevice()).toBe(true);
    Object.assign(win, { innerWidth: 900, innerHeight: 700 });
    win.dispatchEvent(new Event('resize'));
    mock.timers.tick(150);
    expect(detector.getFoldState()).toEqual({ size: 'wide', fold: 'flat', foldRect: null });
    raw = JSON.stringify(snapshot());
    Object.assign(win, { innerWidth: 800, innerHeight: 800 });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(150);
    expect(detector.getFoldState()).toEqual(initial);
    expect(changed).toHaveBeenCalledTimes(4);
    stop();
  });

  it('shares one native read across all subscribers in each applied event', async () => {
    mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
    setBrowserGlobal('document', { documentElement: { classList: { toggle: spies.fn() }, style: { setProperty: spies.fn() } } });
    const detector = await import(`./foldPosture.js?test-run=${testRun}`);
    const stop = detector.watchFoldPosture(() => {
      for (let i = 0; i < 4; i++) detector.getFoldState();
    });
    expect(win.OpenDraftAndroidFold.snapshot).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i++) detector.getFoldState();
    expect(win.OpenDraftAndroidFold.snapshot).toHaveBeenCalledTimes(1);
    raw = JSON.stringify({ ...snapshot(), feature: null });
    win.dispatchEvent(new Event(ANDROID_FOLD_CHANGE_EVENT));
    mock.timers.tick(150);
    expect(win.OpenDraftAndroidFold.snapshot).toHaveBeenCalledTimes(2);
    stop();
  });

});
