import { getDesktop, } from './bridge.js';

export function exists(path, options) {
  return getDesktop().libraryFileExists({ path, options });
}

export function mkdir(path, options) {
  return getDesktop().createLibraryDirectory({ path, options });
}

export function remove(path, options) {
  return getDesktop().removeLibraryFile({ path, options });
}

export function readFile(path, options) {
  return getDesktop().readLibraryFile({ path, options });
}

export function readTextFile(path, options) {
  return getDesktop().readLibraryText({ path, options });
}

export function writeFile(path, contents, options) {
  return getDesktop().writeLibraryFile({ path, contents, options });
}

export function writeTextFile(path, contents, options) {
  return getDesktop().writeLibraryText({ path, contents, options });
}
