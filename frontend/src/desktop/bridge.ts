// The preload exposes only registered operations and events. Main validates the
// sender, payload and any filesystem grants before exercising OS privileges.
interface DesktopBridge {
  platform: 'darwin' | 'win32' | 'linux';
  label: string;
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  listen(event: string, handler: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    openDraftDesktop?: DesktopBridge;
  }
}

export function desktopBridge(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.openDraftDesktop;
}

export async function invoke<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = desktopBridge();
  if (!bridge) throw new Error('OpenDraft desktop services are unavailable.');
  return await bridge.invoke(command, args) as T;
}

export function listen<T>(event: string, handler: (payload: T) => void): () => void {
  const bridge = desktopBridge();
  if (!bridge) throw new Error('OpenDraft desktop events are unavailable.');
  return bridge.listen(event, (payload) => handler(payload as T));
}

export function convertFileSrc(path: string): string {
  return `app://opendraft/local-asset?path=${encodeURIComponent(path)}`;
}
