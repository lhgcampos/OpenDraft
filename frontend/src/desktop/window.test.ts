import { afterEach, expect, it, vi } from 'vitest';
import { getCurrentWindow } from './window';

afterEach(() => vi.unstubAllGlobals());

it('keeps answering close requests as editing handlers come and go', async () => {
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
  listeners.get('window:closeRequested')?.({ id: 9 });
  expect(invoke).toHaveBeenLastCalledWith('window:closeResponse', { id: 9, prevented: false });
  expect(invoke.mock.calls.filter(([command]) => command === 'window:watchClose')).toHaveLength(1);
});
