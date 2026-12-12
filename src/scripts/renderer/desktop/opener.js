import { getDesktop } from './bridge.js';

export function openUrl(url) {
  return getDesktop().openExternalUrl({ url });
}

export function openPath(path) {
  return getDesktop().openPrintFile({ path });
}
