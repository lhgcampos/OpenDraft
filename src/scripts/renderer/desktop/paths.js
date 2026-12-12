import { getDesktop } from './bridge.js';

export function appDataDir() {
  return getDesktop().getLibraryDirectory();
}

export function documentDir() {
  return getDesktop().getDocumentsDirectory();
}

export function join(...parts) {
  return getDesktop().joinFilePath({ parts });
}
