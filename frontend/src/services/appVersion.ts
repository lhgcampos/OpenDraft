import { version as buildVersion } from '../../../package.json';
import { isNativeApp } from './platform';

let installedVersion: string | null = null;
let pending: Promise<string> | null = null;

/** Synchronous callers use the release config until the native version arrives. */
export function getAppVersion(): string {
  return installedVersion ?? buildVersion;
}

/** Respect native packaging overrides; browsers use the version bundled by Vite. */
export async function readAppVersion(): Promise<string> {
  if (!isNativeApp()) return buildVersion;
  if (installedVersion) return installedVersion;
  if (!pending) {
    pending = import('../desktop/app')
      .then(({ getVersion }) => getVersion())
      .then((version) => {
        if (typeof version === 'string' && version.trim()) installedVersion = version.trim();
        return getAppVersion();
      })
      .catch(() => getAppVersion())
      .finally(() => { pending = null; });
  }
  return pending;
}
