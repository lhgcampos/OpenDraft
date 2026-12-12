const cleanup = new Set();
export function onDeactivate(callback) { cleanup.add(callback); return () => { cleanup.delete(callback); }; }
export function stopDictation() { for (const callback of cleanup) callback(); }
