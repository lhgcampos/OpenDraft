import { desktopBridge } from '../desktop/bridge';

/** The desktop host ships without a network provider. The web host has its own service configuration. */
export function onlineServicesEnabled(): boolean {
  return desktopBridge() === undefined;
}

export function requireOnlineServices(): void {
  if (!onlineServicesEnabled()) {
    throw new Error('Online services are disabled in OpenDraft Desktop.');
  }
}
