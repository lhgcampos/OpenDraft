const path = require('node:path');
const fs = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { segment, readJSON, writeJSON, syncDirectory } = require('./projectStore');

function checkpointMeta(checkpoint) {
  return { hash: checkpoint.id, short_hash: checkpoint.id.slice(0, 7),
    message: checkpoint.message, date: checkpoint.createdAt };
}

function versionDirectory(store, projectId) {
  return path.join(store.folder(projectId), 'versions');
}

function objectFile(store, projectId, key) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('Invalid checkpoint content identifier');
  return path.join(store.folder(projectId), 'version-content', key + '.json');
}

async function readObject(filename) {
  const folder = path.dirname(filename);
  try {
    if (await fs.realpath(folder) !== folder) throw new Error('Invalid checkpoint content directory');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  return readJSON(filename, undefined);
}

async function saveCheckpoint(store, projectId, { id, message, createdAt, scripts }) {
  const entries = [];
  for (const { meta, content } of scripts) {
    const raw = content == null ? '' : JSON.stringify(content);
    const key = raw ? createHash('sha256').update(raw).digest('hex') : null;
    if (key) {
      const file = objectFile(store, projectId, key);
      if (await readObject(file) === undefined) await writeJSON(file, content);
    }
    entries.push({ id: meta.id, title: meta.title, format: meta.format, contentKey: key });
  }
  const checkpoint = { id, message, createdAt, scripts: entries };
  await writeJSON(path.join(versionDirectory(store, projectId), segment(id) + '.json'), checkpoint);
  return checkpoint;
}

async function listCheckpoints(store, projectId) {
  await store.read(projectId); // validate path before reading checkpoint files
  const folder = versionDirectory(store, projectId);
  let files;
  try {
    if (await fs.realpath(folder) !== folder) throw new Error('Invalid version directory');
    files = await fs.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const checkpoints = await Promise.all(files.filter(file => file.isFile() && file.name.endsWith('.json'))
    .map(file => readJSON(path.join(folder, file.name), null)));
  return checkpoints.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function readCheckpoint(store, projectId, id) {
  const folder = versionDirectory(store, projectId);
  const key = segment(id);
  let checkpoint;
  try {
    if (await fs.realpath(folder) !== folder) throw new Error('Invalid version directory');
    checkpoint = await readJSON(path.join(folder, key + '.json'), null);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!checkpoint || checkpoint.id !== key) throw new Error('Version not found: ' + key);
  return checkpoint;
}

async function resolveScripts(store, projectId, checkpoint) {
  return Promise.all(checkpoint.scripts.map(async entry => {
    const content = entry.contentKey ? await readObject(objectFile(store, projectId, entry.contentKey)) : null;
    if (content === undefined) throw new Error('Missing content for checkpoint ' + checkpoint.id);
    return { script_id: entry.id, title: entry.title, format: entry.format,
      content: content === null ? '' : JSON.stringify(content), content_hash: entry.contentKey ?? '' };
  }));
}

function registerHistory(register, store, createScript) {
  register('library:versionCreate', (_win, { projectId, message }) => store.run(projectId, async () => {
    const state = await store.read(projectId);
    if (!state.project) throw new Error('Project not found: ' + projectId);
    const [previous] = await listCheckpoints(store, projectId);
    const createdAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous.createdAt) + 1 : 0)).toISOString();
    return checkpointMeta(await saveCheckpoint(store, projectId, {
      id: randomUUID(), message: String(message ?? ''), createdAt, scripts: state.scripts,
    }));
  }));
  register('library:versionList', async (_win, { projectId, scriptId }) =>
    (await listCheckpoints(store, projectId))
      .filter(checkpoint => !scriptId || checkpoint.scripts.some(script => script.id === scriptId))
      .map(checkpointMeta));
  register('library:versionScripts', (_win, { projectId, hash }) => store.run(projectId, async () =>
    resolveScripts(store, projectId, await readCheckpoint(store, projectId, hash))));
  register('library:versionRestore', (_win, { projectId, hash }) => store.update(projectId, async state => {
    const checkpoint = await readCheckpoint(store, projectId, hash);
    const scripts = await resolveScripts(store, projectId, checkpoint);
    const timestamp = new Date().toISOString();
    const formats = new Map(state.scripts.map(s => [s.meta.id, s.meta.format]));
    state.scripts = scripts.map(script => createScript({
      id: script.script_id, title: script.title,
      format: formats.get(script.script_id) ?? script.format,
      content: script.content ? JSON.parse(script.content) : null,
    }, timestamp));
    state.project.updated_at = timestamp;
    return checkpointMeta(checkpoint);
  }));
  register('library:versionDelete', (_win, { projectId, hash }) => store.run(projectId, async () => {
    const checkpoint = await readCheckpoint(store, projectId, hash);
    const keep = new Set((await listCheckpoints(store, projectId))
      .filter(item => item.id !== hash).flatMap(item => item.scripts.map(script => script.contentKey)));
    const folder = versionDirectory(store, projectId);
    await fs.unlink(path.join(folder, segment(hash) + '.json'));
    await syncDirectory(folder);
    for (const key of new Set(checkpoint.scripts.map(script => script.contentKey))) {
      if (!key || keep.has(key)) continue;
      const filename = objectFile(store, projectId, key);
      if (await readObject(filename) !== undefined) await fs.rm(filename, { force: true });
    }
  }));
}

module.exports = { registerHistory, saveCheckpoint };
