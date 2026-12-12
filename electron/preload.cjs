const { contextBridge, ipcRenderer } = require('electron');

const labelArgument = process.argv.find(arg => arg.startsWith('--opendraft-label='));
const events = new Set(['open-file', 'window:closeRequested']);

contextBridge.exposeInMainWorld('openDraftDesktop', {
  platform: process.platform,
  label: labelArgument?.slice('--opendraft-label='.length) ?? 'main',
  // Only a single IPC channel is reachable, with named operations and trusted
  // sender checks in the main process. No Electron events cross the bridge.
  invoke(command, args) {
    if (typeof command !== 'string') throw new TypeError('Invalid desktop operation');
    return ipcRenderer.invoke('opendraft:invoke', command, args);
  },
  listen(event, callback) {
    if (!events.has(event) || typeof callback !== 'function') throw new TypeError('Invalid desktop event');
    const channel = `opendraft:event:${event}`;
    const receive = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, receive);
    return () => ipcRenderer.removeListener(channel, receive);
  },
});
