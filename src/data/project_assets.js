const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readBytes, resolvedParent } = require('../ipc/files/file_io');
const { segment } = require('./projectStore');

function assetFilename(libraryDirectory, projectId, filename) {
  if (typeof filename !== 'string' || !filename || /[\\/\u0000-\u001f]/.test(filename) ||
      filename === '.' || filename === '..') throw new Error('Invalid asset filename');
  return path.join(libraryDirectory, 'assets', segment(projectId), filename);
}

async function validateParent(filename) {
  if (await resolvedParent(filename) !== filename) throw new Error('Invalid project asset directory');
}

async function discardAssetFile(filename) {
  try {
    await validateParent(filename);
    await fs.rm(filename, { force: true });
  } catch (error) {
    // The JSON catalog has already committed. The file can remain if the
    // operating system prevents cleanup, just as with removed projects.
    console.warn('Could not remove unused project asset:', error.message);
  }
}

function registerProjectAssets(register, store, libraryDirectory) {
  register('library:assetCatalog', async () => {
    const states = await Promise.all((await store.ids()).map(id => store.read(id)));
    return states.flatMap(state => state.assets.map(({ id, filename }) => ({ id, filename })));
  });
  register('library:assetList', async (_win, { projectId, assetId }) =>
    (await store.read(projectId)).assets.filter(asset => !assetId || asset.id === assetId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)));
  register('library:assetRead', (_win, { projectId, assetId }) => store.run(projectId, async () => {
    const { assets } = await store.read(projectId);
    const asset = assets.find(item => item.id === assetId);
    if (!asset) throw new Error('Asset not found: ' + assetId);
    const filename = assetFilename(libraryDirectory, projectId, asset.filename);
    await validateParent(filename);
    return readBytes(filename);
  }));
  register('library:assetRecord', (_win, { projectId, asset, bytes, replace }) => store.run(projectId, async () => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Expected asset bytes');
    segment(asset.id);
    const state = await store.read(projectId);
    if (!state.project) throw new Error('Project not found: ' + projectId);
    const index = state.assets.findIndex(item => item.id === asset.id);
    const previous = state.assets[index];
    const entry = { ...(previous && !replace ? previous : asset), size_bytes: bytes.byteLength };
    if (state.assets.some(item => item.id !== asset.id && item.filename === entry.filename)) {
      throw new Error('This asset filename is already in use');
    }
    const filename = assetFilename(libraryDirectory, projectId, entry.filename);
    await validateParent(filename);
    await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
    // Publish the bytes before the catalog can reference them. The catalog is
    // replaced atomically while all readers and writers hold the project lock.
    await atomicWrite(filename, bytes);
    if (previous) state.assets[index] = entry;
    else state.assets.push(entry);
    await store.write(projectId, state);
    if (previous && previous.filename !== entry.filename && !state.assets.some(item => item.filename === previous.filename)) {
      await discardAssetFile(assetFilename(libraryDirectory, projectId, previous.filename));
    }
    return entry;
  }));
  register('library:assetTags', (_win, { projectId, assetId, tags }) =>
    store.update(projectId, state => {
      const asset = state.assets.find(item => item.id === assetId);
      if (asset) asset.tags = tags;
      else return false;
    }, { optional: true }));
  register('library:assetRemove', (_win, { projectId, assetId }) => store.run(projectId, async () => {
    const state = await store.read(projectId);
    const asset = state.assets.find(item => item.id === assetId);
    if (!asset) return;
    state.assets = state.assets.filter(item => item.id !== assetId);
    await store.write(projectId, state);
    if (!state.assets.some(item => item.filename === asset.filename)) {
      await discardAssetFile(assetFilename(libraryDirectory, projectId, asset.filename));
    }
  }));
}

module.exports = { registerProjectAssets };
