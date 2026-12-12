import { invoke } from './bridge';

export function openUrl(url: string): Promise<void> {
  return invoke('opener:openUrl', { url });
}

export function openPath(path: string): Promise<void> {
  return invoke('opener:openPath', { path });
}
