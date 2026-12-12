import manifest from '../../../../package.json' with { type: 'json' };
import { isNativeApp } from './platform.js';

const { version: buildVersion } = manifest;
let installedVersion = null;
let pending = null;

/** Synchronous callers use the release config until the native version arrives. */
export function getAppVersion() {
  return installedVersion ?? buildVersion;
}

/** Respect native packaging overrides; browsers use the version from the build manifest. */
export async function readAppVersion() {
  if (!isNativeApp()) return buildVersion;
  if (installedVersion) return installedVersion;
  if (!pending) {
    pending = import('../desktop/app.js')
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
