const { appInvokeChannels } = require('./preload/app_bridge');
const { filesInvokeChannels } = require('./preload/files_bridge');
const { libraryInvokeChannels } = require('./preload/library_bridge');
const { windowsInvokeChannels, windowsEventChannels } = require('./preload/windows_bridge');

const INVOKE_CHANNEL_GROUPS = Object.freeze({
  app: appInvokeChannels,
  files: filesInvokeChannels,
  library: libraryInvokeChannels,
  windows: windowsInvokeChannels,
});

const invokeChannels = new Set(Object.values(INVOKE_CHANNEL_GROUPS).flat());
const eventChannels = new Set(windowsEventChannels);

function createPreloadIpc(ipcRenderer) {
  return {
    safeInvoke(channel, payload) {
      if (!invokeChannels.has(channel)) throw new Error('Unknown OpenDraft IPC operation');
      return payload === undefined ? ipcRenderer.invoke(channel) : ipcRenderer.invoke(channel, payload);
    },
    safeOn(channel, callback) {
      if (!eventChannels.has(channel) || typeof callback !== 'function') {
        throw new TypeError('Invalid OpenDraft IPC event subscription');
      }
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    },
  };
}

module.exports = { createPreloadIpc, INVOKE_CHANNEL_GROUPS };
