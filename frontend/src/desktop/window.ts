import { invoke, listen } from './bridge';

interface Position { x: number; y: number }
interface Size { width: number; height: number }
interface DisplayArea { position: Position; size: Size }

export interface Monitor extends DisplayArea {
  scaleFactor: number;
  workArea?: DisplayArea;
}

export function availableMonitors(): Promise<Monitor[]> {
  return invoke<Monitor[]>('window:availableMonitors');
}

interface CloseRequest {
  preventDefault(): void;
}

type CloseHandler = (event: CloseRequest) => void | Promise<void>;
const closeHandlers = new Set<CloseHandler>();
let stopCloseEvents: (() => void) | undefined;
let watchingClose: Promise<void> | undefined;

async function onCloseRequested(handler: CloseHandler): Promise<() => void> {
  closeHandlers.add(handler);
  if (!stopCloseEvents) {
    stopCloseEvents = listen<{ id: number }>('window:closeRequested', ({ id }) => {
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
      void invoke('window:closeResponse', { id, prevented }).catch((error) => {
        console.error('[window] Could not reply to a close request:', error);
      });
    });
    watchingClose = invoke('window:watchClose', { enabled: true });
  }
  try {
    await watchingClose;
  } catch (error) {
    closeHandlers.delete(handler);
    stopCloseEvents?.();
    stopCloseEvents = undefined;
    watchingClose = undefined;
    throw error;
  }
  return () => {
    if (!closeHandlers.delete(handler) || closeHandlers.size) return;
    stopCloseEvents?.();
    stopCloseEvents = undefined;
    watchingClose = undefined;
    void invoke('window:watchClose', { enabled: false }).catch((error) => {
      console.error('[window] Could not stop watching close requests:', error);
    });
  };
}

const currentWindow = {
  onCloseRequested,
  listen<T>(event: string, handler: (event: { payload: T }) => void): () => void {
    return listen<T>(event, (payload) => handler({ payload }));
  },
  destroy: () => invoke('window:destroy'),
  outerPosition: () => invoke<Position>('window:outerPosition'),
  innerPosition: () => invoke<Position>('window:innerPosition'),
  outerSize: () => invoke<Size>('window:outerSize'),
  scaleFactor: () => invoke<number>('window:scaleFactor'),
  setFullscreen: (value: boolean) => invoke('window:setFullscreen', { value }),
  setTheme: (theme: 'light' | 'dark') => invoke('window:setTheme', { theme }),
};

export function getCurrentWindow(): typeof currentWindow {
  return currentWindow;
}

export const getCurrentWebviewWindow = getCurrentWindow;
