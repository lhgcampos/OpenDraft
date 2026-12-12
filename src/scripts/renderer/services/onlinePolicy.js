// The Electron renderer uses the local library and bundled assets.
export function onlineServicesEnabled() {
  return false;
}

export function requireOnlineServices() {
  throw new Error('Online services are disabled in OpenDraft Desktop.');
}
