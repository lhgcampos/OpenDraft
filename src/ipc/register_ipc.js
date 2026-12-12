/**
 * Register one named IPC operation. Every domain uses the same trusted-frame
 * and payload checks, with domain-specific validation in its own handler.
 */
function createIpcRegistrar({ ipcMain, BrowserWindow, isTrustedWindow, isTrustedUrl }) {
  return (channel, handler) => {
    ipcMain.handle(channel, (event, payload) => {
      const { sender, senderFrame } = event;
      const window = BrowserWindow.fromWebContents(sender);
      if (!window || !senderFrame || !isTrustedWindow(window) ||
          senderFrame !== sender.mainFrame || !isTrustedUrl(senderFrame.url)) {
        throw new Error('Untrusted desktop request');
      }
      if (payload !== undefined && (payload === null || typeof payload !== 'object' || Array.isArray(payload))) {
        throw new Error('Invalid desktop request payload');
      }
      return handler(window, payload ?? {});
    });
  };
}

module.exports = { createIpcRegistrar };
