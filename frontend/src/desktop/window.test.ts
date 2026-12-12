import { afterEach, expect, it, vi } from 'vitest';
import { getCurrentWindow } from './window';

afterEach(() => vi.unstubAllGlobals());

it('keeps the window open while a close handler saves and releases the watch afterwards', async () => {
  const listeners = new Map<string, (payload: unknown) => void>();
  const invoke = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('window', {
    openDraftDesktop: {
      invoke,
      listen(event: string, handler: (payload: unknown) => void) {
        listeners.set(event, handler);
        return () => listeners.delete(event);
      },
    },
  });

  const appWindow = getCurrentWindow();
  const allow = await appWindow.onCloseRequested(() => {});
  const saving = await appWindow.onCloseRequested((event) => { event.preventDefault(); });
  expect(invoke).toHaveBeenCalledWith('window:watchClose', { enabled: true });

  listeners.get('window:closeRequested')?.({ id: 7 });
  expect(invoke).toHaveBeenLastCalledWith('window:closeResponse', { id: 7, prevented: true });

  saving();
  listeners.get('window:closeRequested')?.({ id: 8 });
  expect(invoke).toHaveBeenLastCalledWith('window:closeResponse', { id: 8, prevented: false });

  allow();
  expect(listeners.has('window:closeRequested')).toBe(false);
  expect(invoke).toHaveBeenLastCalledWith('window:watchClose', { enabled: false });
});
