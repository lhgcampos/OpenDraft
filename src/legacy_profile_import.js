const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

// The earlier Electron editor stored preferences and crash recovery in a
// Chromium app:// origin. Read that data as an import once, since a file:
// document uses its own storage. The previous origin never loads app code.
function createLegacyProfileImport({ BrowserWindow, protocol, profile, entry }) {
  const marker = path.join(profile, 'renderer-profile-imported');
  const alreadyImported = existsSync(marker);
  const shouldImport = !alreadyImported && existsSync(path.join(profile, 'Local Storage', 'leveldb'));
  let destinationId = null;

  async function run() {
    if (alreadyImported) return;
    if (!shouldImport) {
      await fs.mkdir(profile, { recursive: true });
      await fs.writeFile(marker, '1\n', { mode: 0o600 });
      return;
    }
    const hiddenWindow = () => new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    let previous;
    let destination;
    try {
      protocol.handle('app', request => {
        if (request.url !== 'app://opendraft/') return new Response(null, { status: 404 });
        return new Response('<!doctype html><meta charset="utf-8">', {
          headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'none'" },
        });
      });
      previous = hiddenWindow();
      await previous.loadURL('app://opendraft/');
      const entries = await previous.webContents.executeJavaScript(
        'Object.entries(localStorage).filter(([name]) => /^opendraft[:_.-]/i.test(name) && !/(?:auth|token|password|secret)/i.test(name))',
      );
      if (entries.length) {
        destination = hiddenWindow();
        destinationId = destination.webContents.id;
        await destination.loadFile(entry);
        await destination.webContents.executeJavaScript(
          `for (const [name, value] of ${JSON.stringify(entries)}) {
            if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
          }`,
        );
      }
      await fs.writeFile(marker, '1\n', { mode: 0o600 });
    } finally {
      destinationId = null;
      if (destination && !destination.isDestroyed()) destination.destroy();
      if (previous && !previous.isDestroyed()) previous.destroy();
      protocol.unhandle('app');
    }
  }

  return {
    shouldImport,
    run,
    blocksScript: ({ webContentsId, resourceType }) =>
      destinationId !== null && webContentsId === destinationId && resourceType === 'script',
  };
}

module.exports = { createLegacyProfileImport };
