import { invoke } from './bridge';

interface FileFilter {
  name: string;
  extensions: string[];
}

interface SaveOptions {
  title?: string;
  defaultPath?: string;
  filters?: FileFilter[];
}

interface OpenOptions extends SaveOptions {
  multiple?: boolean;
  directory?: boolean;
}

interface ConfirmOptions {
  title?: string;
  kind?: 'info' | 'warning' | 'error';
  okLabel?: string;
  cancelLabel?: string;
}

export function open(options: OpenOptions & { multiple: true }): Promise<string[] | null>;
export function open(options?: OpenOptions & { multiple?: false }): Promise<string | null>;
export function open(options?: OpenOptions): Promise<string | string[] | null> {
  return invoke<string | string[] | null>('dialog:open', { options });
}

export function save(options?: SaveOptions): Promise<string | null> {
  return invoke<string | null>('dialog:save', { options });
}

export function confirm(message: string, options?: ConfirmOptions): Promise<boolean> {
  return invoke<boolean>('dialog:confirm', { message, options });
}
