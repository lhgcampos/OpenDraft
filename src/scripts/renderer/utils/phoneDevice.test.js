import { format as formatTestName } from 'node:util';
import { setBrowserGlobal, restoreBrowserGlobals } from '../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect } from 'expect';
import { isPhoneDevice, watchPhoneDevice } from "./phoneDevice.js";

/** A device with this pointer and this screen, in CSS px. */
function device(pointer, width, height) {
  setBrowserGlobal('matchMedia', (q) => ({ matches: q === `(pointer: ${pointer})` }));
  setBrowserGlobal('screen', { width, height });
  Object.defineProperty(window, 'screen', { value: { width, height }, configurable: true });
}

describe('isPhoneDevice', () => {
  afterEach(() => restoreBrowserGlobals());

  for (const row of [
    ['Pixel 6, portrait', 411, 914],
    ['Pixel 6, landscape', 914, 411],
    ['iPhone 16 Pro Max', 440, 956],
    ['iPhone SE', 375, 667],
  ]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('is true for a %s').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((_name, w, h) => {
    device('coarse', w, h);
    expect(isPhoneDevice()).toBe(true);
  })(...values));
};

  for (const row of [
    ['iPad mini', 744, 1133],
    ['7" Android tablet', 600, 1024],
    ['iPad Air 11"', 820, 1180],
  ]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('is false for an %s').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((_name, w, h) => {
    device('coarse', w, h);
    expect(isPhoneDevice()).toBe(false);
  })(...values));
};

  it('keeps the screen rule for ordinary iPhone and iPad windows', () => {
    device('coarse', 951, 669);
    setBrowserGlobal('navigator', { userAgent: 'iPhone' });
    setBrowserGlobal('window', { screen: { width: 951, height: 669 }, innerWidth: 475, innerHeight: 669 });
    expect(isPhoneDevice()).toBe(false);
    setBrowserGlobal('window', { screen: { width: 951, height: 669 }, innerWidth: 951, innerHeight: 669 });
    expect(isPhoneDevice()).toBe(false);
    setBrowserGlobal('window', { screen: { width: 390, height: 844 }, innerWidth: 951, innerHeight: 669 });
    expect(isPhoneDevice()).toBe(true);
    setBrowserGlobal('navigator', { userAgent: 'iPad' });
    setBrowserGlobal('window', { screen: { width: 820, height: 1180 }, innerWidth: 375, innerHeight: 900 });
    expect(isPhoneDevice()).toBe(false);
  });

  it('is false for a mouse, however small the screen', () => {
    device('fine', 400, 800);
    expect(isPhoneDevice()).toBe(false);
  });

  it('is false when the platform cannot say', () => {
    setBrowserGlobal('matchMedia', () => { throw new Error('unsupported'); });
    expect(isPhoneDevice()).toBe(false);
  });
});

describe('watchPhoneDevice', () => {
  // The suite runs under Node; a bare EventTarget is all of
  // `window` the watcher needs.
  beforeEach(() => setBrowserGlobal('window', new EventTarget()));
  afterEach(() => restoreBrowserGlobals());

  it('reports a phone turning into a desktop on resize, and back', () => {
    device('coarse', 411, 914);
    const seen = [];
    const stop = watchPhoneDevice((p) => seen.push(p));

    // DevTools device mode switched off: a mouse and a desktop screen.
    device('fine', 1440, 900);
    window.dispatchEvent(new Event('resize'));
    device('coarse', 390, 844);
    window.dispatchEvent(new Event('resize'));
    expect(seen).toEqual([false, true]);

    stop();
    device('fine', 1440, 900);
    window.dispatchEvent(new Event('resize'));
    expect(seen).toEqual([false, true]);
  });

  it('stays quiet while the answer does not change', () => {
    device('coarse', 411, 914);
    const onChange = spies.fn();
    const stop = watchPhoneDevice(onChange);
    device('coarse', 914, 411); // turned on its side: still a phone
    window.dispatchEvent(new Event('orientationchange'));
    expect(onChange).not.toHaveBeenCalled();
    stop();
  });
});
