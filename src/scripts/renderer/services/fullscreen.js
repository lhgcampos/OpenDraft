import { getCurrentWindow } from '../desktop/window.js';

export async function setAppFullscreen(on) {
  try {
    await getCurrentWindow().setFullscreen(on);
  } catch (err) {
    console.info('[focusMode] full screen unavailable:', err);
  }
}
