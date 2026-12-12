import { invoke } from './bridge';

export function getVersion(): Promise<string> {
  return invoke<string>('app:getVersion');
}
