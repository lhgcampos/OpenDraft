import { getDesktop, } from './bridge.js';


export function availableMonitors() {
  return getDesktop().listMonitors();
}


const closeHandlers = new Set();
let watchingClose;

async function onCloseRequested(handler) {
  if (!watchingClose) {
    // Keep the listener for the life of the renderer so close requests are
    // always answered, even between an effect's cleanup and registration.
    const stop = getDesktop().onWindowCloseRequested(({ id }) => {
      let prevented = false;
      const request = { preventDefault: () => { prevented = true; } };
      for (const closeHandler of closeHandlers) {
        // Each handler decides synchronously whether it needs the window kept
        // open. Its save or confirmation can then finish asynchronously.
        try {
          void Promise.resolve(closeHandler(request)).catch((error) => {
            console.error('[window] Could not finish handling a close request:', error);
          });
        } catch (error) {
          prevented = true;
          console.error('[window] Could not handle a close request:', error);
        }
      }
      void getDesktop().respondWindowClose({ id, prevented }).catch((error) => {
        console.error('[window] Could not reply to a close request:', error);
      });
    });
    watchingClose = getDesktop().watchWindowClose({ enabled: true }).catch(error => {
      stop();
      watchingClose = undefined;
      throw error;
    });
  }
  closeHandlers.add(handler);
  try {
    await watchingClose;
  } catch (error) {
    closeHandlers.delete(handler);
    throw error;
  }
  return () => { closeHandlers.delete(handler); };
}

const currentWindow = {
  onCloseRequested,
  destroy: () => getDesktop().closeEditorWindow(),
  outerPosition: () => getDesktop().getWindowOuterPosition(),
  innerPosition: () => getDesktop().getWindowInnerPosition(),
  outerSize: () => getDesktop().getWindowOuterSize(),
  scaleFactor: () => getDesktop().getWindowScaleFactor(),
  setFullscreen: (value) => getDesktop().setWindowFullscreen({ value }),
  setTheme: (theme) => getDesktop().setWindowTheme({ theme }),
};

export function getCurrentWindow() {
  return currentWindow;
}
