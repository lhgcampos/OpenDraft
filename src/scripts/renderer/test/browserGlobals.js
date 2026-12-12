const original = new Map();

/** Supply browser APIs needed by a unit test running without a DOM. */
export function setBrowserGlobal(name, value) {
  if (!original.has(name)) original.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

export function restoreBrowserGlobals() {
  for (const [name, descriptor] of original) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  original.clear();
}
