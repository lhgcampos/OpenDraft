const { contextBridge, ipcRenderer } = require('electron');
const { createPreloadIpc } = require('./preload_ipc_allowlist');
const { createAppBridge } = require('./preload/app_bridge');
const { createFilesBridge } = require('./preload/files_bridge');
const { createLibraryBridge } = require('./preload/library_bridge');
const { createWindowsBridge } = require('./preload/windows_bridge');

const prefix = '--opendraft-label=';
const labelArgument = process.argv.find(argument => argument.startsWith(prefix));

if (process.isMainFrame && labelArgument && location.protocol === 'file:') {
  const ipc = createPreloadIpc(ipcRenderer);
  contextBridge.exposeInMainWorld('openDraft', {
    platform: process.platform,
    label: labelArgument.slice(prefix.length),
    ...createAppBridge(ipc),
    ...createFilesBridge(ipc),
    ...createLibraryBridge(ipc),
    ...createWindowsBridge(ipc),
  });
}
