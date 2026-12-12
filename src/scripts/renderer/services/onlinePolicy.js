import { desktopBridge } from '../desktop/bridge.js';

/** The desktop host ships without a network provider. The web host has its own service configuration. */
export function onlineServicesEnabled() {
  return desktopBridge() === undefined;
}

export function requireOnlineServices() {
  if (!onlineServicesEnabled()) {
    throw new Error('Online services are disabled in OpenDraft Desktop.');
  }
}
