import { isDesktopApp } from './platform.js';

/** True only in the desktop app, where monitor queries are safe. */
export function canQueryMonitors() {
  return isDesktopApp();
}

/** The displays, in the desktop app; none anywhere else. */
export async function availableMonitorsOnDesktop() {
  if (!canQueryMonitors()) return [];
  const { availableMonitors } = await import('../desktop/window.js');
  return availableMonitors();
}
