import { invoke } from './bridge';

export const BaseDirectory = { AppData: 'AppData' } as const;

interface FileOptions {
  baseDir?: typeof BaseDirectory.AppData;
  recursive?: boolean;
}

export function exists(path: string, options?: FileOptions): Promise<boolean> {
  return invoke<boolean>('fs:exists', { path, options });
}

export function mkdir(path: string, options?: FileOptions): Promise<void> {
  return invoke('fs:mkdir', { path, options });
}

export function remove(path: string, options?: FileOptions): Promise<void> {
  return invoke('fs:remove', { path, options });
}

export function readFile(path: string, options?: FileOptions): Promise<Uint8Array<ArrayBuffer>> {
  return invoke<Uint8Array<ArrayBuffer>>('fs:readFile', { path, options });
}

export function readTextFile(path: string, options?: FileOptions): Promise<string> {
  return invoke<string>('fs:readTextFile', { path, options });
}

export function writeFile(path: string, contents: Uint8Array, options?: FileOptions): Promise<void> {
  return invoke('fs:writeFile', { path, contents, options });
}

export function writeTextFile(path: string, contents: string, options?: FileOptions): Promise<void> {
  return invoke('fs:writeTextFile', { path, contents, options });
}
