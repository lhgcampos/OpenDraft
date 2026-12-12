const path = require('node:path');
const { fileURLToPath } = require('node:url');

function createWindowNavigationPolicy(entry) {
  function isEditorUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'file:' && !url.host && path.resolve(fileURLToPath(url)) === entry;
    } catch {
      return false;
    }
  }

  function attachToWebContents(contents) {
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-redirect', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  }

  return { isEditorUrl, attachToWebContents };
}

module.exports = { createWindowNavigationPolicy };
