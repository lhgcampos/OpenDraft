export function desktopBridge() {
  return typeof window === 'undefined' ? undefined : window.openDraft;
}

export function getDesktop() {
  const desktop = desktopBridge();
  if (!desktop) throw new Error('OpenDraft desktop services are unavailable.');
  return desktop;
}

export function convertFileSrc(path) {
  return `opendraft-asset://local/?path=${encodeURIComponent(path)}`;
}
