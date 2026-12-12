/** Public renderer settings copied into the package by the asset build. */


export function buildSetting(key) {
  if (typeof OPENDRAFT_BUILD_ENV !== 'undefined') return OPENDRAFT_BUILD_ENV?.[key] ?? '';
  return typeof process === 'undefined' ? '' : process.env[key] ?? '';
}

/** Public data under the Electron entry document or the web deployment root. */
export function bundledAssetUrl(path) {
  const name = path.replace(/^\/+/, '');
  const current = typeof window === 'undefined' ? undefined : window.location;
  return current?.protocol === 'file:'
    ? new URL(`./generated/${name}`, current.href).href
    : `/${name}`;
}
