import { getFoldState } from '../utils/foldPosture.js';

export function setFoldedDevice(t, initial) {
  const previous = {};
  for (const name of ['window', 'DOMRect', 'navigator']) {
    previous[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  }
  const page = { ...window, innerWidth: 800, innerHeight: 800, matchMedia: () => ({ matches: true }) };
  Object.defineProperty(globalThis, 'window', { value: page, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '', devicePosture: {} }, configurable: true });
  Object.defineProperty(globalThis, 'DOMRect', { value: class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  }, configurable: true });

  function set(posture) {
    page.innerWidth = posture === 'cover' ? 390 : 800;
    page.viewport = { segments: posture === 'cover' || posture === 'ordinary' ? [] : [
      { left: 0, top: 0, width: posture === 'laptop' ? 800 : 390, height: posture === 'laptop' ? 390 : 800 },
      posture === 'laptop'
        ? { left: 0, top: 410, width: 800, height: 390 }
        : { left: 410, top: 0, width: 390, height: 800 },
    ] };
    navigator.devicePosture.type = ['book', 'laptop'].includes(posture) ? 'folded' : 'continuous';
    getFoldState();
  }
  set(initial);
  t.after(() => {
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return set;
}
