const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { writeJSON } = require('./data/projectStore');
const { recoverOfflineCloudDrafts } = require('./data/recover_offline_cloud_drafts');

// Serialized into a hidden window. Open only an existing database and filter
// the queue before returning any rows to the main process.
async function readOfflineQueue() {
  const cacheName = 'opendraft-offline-cloud';
  if (!(await indexedDB.databases()).some(database => database.name === cacheName)) return [];
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(cacheName);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    if (!database.objectStoreNames.contains('scripts')) return [];
    return await new Promise((resolve, reject) => {
      const rows = [];
      const transaction = database.transaction('scripts', 'readonly');
      transaction.oncomplete = () => resolve(rows);
      transaction.onabort = () => reject(transaction.error);
      const cursor = transaction.objectStore('scripts').openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        const { state, scope, projectId, scriptId, script, project } = entry.value ?? {};
        if (['pending', 'conflict', 'problem'].includes(state)) {
          rows.push({
            state, scope, projectId, scriptId,
            script: { meta: { title: script?.meta?.title, format: script?.meta?.format }, content: script?.content },
            project: { name: project?.name },
          });
        }
        entry.continue();
      };
    });
  } finally {
    database.close();
  }
}

// The earlier Electron editor stored preferences and crash recovery in a
// Chromium app:// origin. Read that data as an import once, since a file:
// document uses its own storage. The previous origin never loads app code.
function createLegacyProfileImport({ BrowserWindow, protocol, profile, entry }) {
  const marker = path.join(profile, 'renderer-profile-imported');
  const alreadyImported = existsSync(marker);
  const draftsMarker = path.join(profile, 'offline-drafts-imported.json');
  const importPreferences = !alreadyImported && existsSync(path.join(profile, 'Local Storage', 'leveldb'));
  const importDrafts = !existsSync(draftsMarker) && existsSync(path.join(profile, 'IndexedDB'));
  const shouldImport = importPreferences || importDrafts;
  let destinationId = null;

  async function run(store) {
    const recoverDrafts = importDrafts && store;
    if (!importPreferences && !recoverDrafts) {
      if (alreadyImported) return;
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
      const entries = importPreferences ? await previous.webContents.executeJavaScript(
        'Object.entries(localStorage).filter(([name]) => /^opendraft[:_.-]/i.test(name) && !/(?:auth|token|password|secret)/i.test(name))',
      ) : [];
      if (entries.length || recoverDrafts) {
        destination = hiddenWindow();
        destinationId = destination.webContents.id;
        await destination.loadFile(entry);
        if (entries.length) await destination.webContents.executeJavaScript(
          `for (const [name, value] of ${JSON.stringify(entries)}) {
            if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
          }`,
        );
      }
      if (!alreadyImported) await fs.writeFile(marker, '1\n', { mode: 0o600 });
      if (recoverDrafts) {
        const script = `(${readOfflineQueue})()`;
        for (const [origin, window] of [['app', previous], ['file', destination]]) {
          await recoverOfflineCloudDrafts(store, origin, await window.webContents.executeJavaScript(script));
        }
        await writeJSON(path.join(await fs.realpath(profile), path.basename(draftsMarker)), true);
      }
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
