import { getDesktop } from './bridge.js';

export function getVersion() {
  return getDesktop().getAppVersion();
}
