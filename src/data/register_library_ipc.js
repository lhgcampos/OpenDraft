const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ProjectStore, syncDirectory } = require('./projectStore');
const { registerProjectAssets } = require('./project_assets');
const { registerProjectLibrary } = require('./project_library');
const { registerDeviceSync } = require('./device_sync_store');
const { importSqliteLibrary } = require('./import_sqlite_library');

const previousAppId = 'com.proteus.opendraft';
const legacyFolders = ['assets', 'scratch-assets', 'file-fallback', 'source-backups'];

async function stat(filename) {
  try {
    return await fs.lstat(filename);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function importInto(library, previousDb) {
  const staging = path.join(library, '.import-' + randomUUID());
  const projects = path.join(staging, 'projects');
  await fs.mkdir(projects, { recursive: true, mode: 0o700 });
  try {
    const previous = previousDb ? await stat(previousDb) : null;
    if (previous) {
      if (!previous.isFile()) throw new Error('Invalid previous OpenDraft database');
      const templates = path.join(staging, 'formatting-templates.json');
      await importSqliteLibrary(previousDb, new ProjectStore(staging), templates);
      await fs.rename(templates, path.join(library, 'formatting-templates.json'));
    }
    // Publishing the projects directory marks this import complete. Reopening
    // after a crash before the rename retries from the unchanged old data.
    await fs.rename(projects, path.join(library, 'projects'));
    await syncDirectory(library);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function initializeLibrary(app, { importLegacy = true } = {}) {
  const userData = app.getPath('userData');
  await fs.mkdir(userData, { recursive: true, mode: 0o700 });
  const profile = await fs.realpath(userData);
  const library = path.join(profile, 'library');
  const legacyConfig = path.join(app.getPath('appData'), previousAppId);
  const existing = await stat(library);
  if (existing && !existing.isDirectory()) throw new Error('Invalid OpenDraft library directory');

  if (!existing) {
    const staging = path.join(profile, '.library-' + randomUUID());
    await fs.mkdir(staging, { mode: 0o700 });
    try {
      if (importLegacy) {
        const legacyData = process.platform === 'linux'
          ? path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local/share'), previousAppId)
          : legacyConfig;
        for (const folder of legacyFolders) {
          const from = path.join(legacyData, folder);
          if (!(await stat(from))?.isDirectory()) continue;
          await fs.cp(from, path.join(staging, folder), {
            recursive: true,
            filter: async file => {
              const info = await fs.lstat(file);
              return info.isFile() || info.isDirectory();
            },
          });
        }
      }
      // Retain recoverable files even when importing SQL records fails. The
      // projects directory is published independently after conversion.
      await fs.rename(staging, library);
      await syncDirectory(profile);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  const projects = await stat(path.join(library, 'projects'));
  if (projects && !projects.isDirectory()) throw new Error('Invalid OpenDraft project directory');
  if (!projects) {
    const previousProfile = path.join(library, 'opendraft.db');
    let previousDb = importLegacy ? path.join(legacyConfig, 'opendraft.db') : null;
    if (await stat(previousProfile)) previousDb = previousProfile;
    await importInto(library, previousDb);
  }
  return library;
}

async function registerLibraryIpc(register, { app, importLegacy = true }) {
  let directory;
  try {
    directory = await initializeLibrary(app, { importLegacy });
  } catch (error) {
    console.error('Could not initialize the OpenDraft project library:', error.message);
    register('library:ping', () => {
      throw new Error('Could not open the OpenDraft project library: ' + error.message);
    });
    return undefined;
  }
  const store = new ProjectStore(directory);
  registerProjectLibrary(register, store, directory);
  registerProjectAssets(register, store, directory);
  registerDeviceSync(register, store);
  return store;
}

module.exports = { initializeLibrary, registerLibraryIpc };
