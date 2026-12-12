import { getDesktop, } from './bridge.js';


export function open(options) {
  return getDesktop().openFileDialog({ options });
}

export function save(options) {
  return getDesktop().saveFileDialog({ options });
}

export function confirm(message, options) {
  return getDesktop().confirmDialog({ message, options });
}
