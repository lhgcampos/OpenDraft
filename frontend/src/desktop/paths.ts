import { invoke } from './bridge';

export function appDataDir(): Promise<string> {
  return invoke<string>('path:appDataDir');
}

export function documentDir(): Promise<string> {
  return invoke<string>('path:documentDir');
}

export function join(...parts: string[]): Promise<string> {
  return invoke<string>('path:join', { parts });
}
