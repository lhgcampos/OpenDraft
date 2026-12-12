const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function segment(id) {
  if (typeof id !== 'string' || !/^[a-z0-9~][a-z0-9_.~-]{0,199}$/i.test(id) || id.endsWith('.')) {
    throw new Error('Invalid project record identifier');
  }
  return id;
}

function emptyProject() {
  return { schemaVersion: 1, project: null, scripts: [], assets: [], locations: null,
    links: [], folderIgnores: [], sync: { binding: null, scripts: [], attempts: [] } };
}

async function readJSON(filename, missing) {
  try {
    const st = await fs.lstat(filename);
    if (!st.isFile()) throw new Error('Invalid JSON store file');
    return JSON.parse(await fs.readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw error;
  }
}

async function syncDirectory(directory) {
  if (process.platform === 'win32') return;
  const descriptor = await fs.open(directory, 'r');
  try {
    await descriptor.sync();
  } catch (error) {
    if (error.code !== 'EINVAL' && error.code !== 'ENOTSUP') throw error;
  } finally {
    await descriptor.close();
  }
}

async function writeJSON(filename, value) {
  const parent = path.dirname(filename);
  await fs.mkdir(parent, { recursive: true, mode: 0o700 });
  if (await fs.realpath(parent) !== parent) throw new Error('Invalid JSON store directory');
  const temp = path.join(parent, '.' + randomUUID() + '.tmp');
  try {
    const descriptor = await fs.open(temp, 'wx', 0o600);
    try {
      await descriptor.writeFile(JSON.stringify(value), 'utf8');
      await descriptor.sync();
    } finally {
      await descriptor.close();
    }
    await fs.rename(temp, filename);
    await syncDirectory(parent);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

class ProjectStore {
  constructor(libraryDirectory, { projectDirectory = path.join(libraryDirectory, 'projects') } = {}) {
    this.directory = projectDirectory;
    this.pending = new Map();
  }

  folder(id) {
    return path.join(this.directory, segment(id));
  }

  async ids() {
    const entries = await fs.readdir(this.directory, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name);
  }

  async read(id) {
    const folder = this.folder(id);
    try {
      if (await fs.realpath(folder) !== folder) throw new Error('Invalid project directory');
    } catch (error) {
      if (error.code === 'ENOENT') return emptyProject();
      throw error;
    }
    const data = await readJSON(path.join(folder, 'project.json'), null);
    if (!data) return emptyProject();
    if (data.schemaVersion !== 1 || (data.project && data.project.id !== id)) {
      throw new Error('Invalid OpenDraft project');
    }
    return data;
  }

  async run(id, work) {
    const next = (this.pending.get(id) ?? Promise.resolve()).catch(() => {}).then(work);
    this.pending.set(id, next);
    try {
      return await next;
    } finally {
      if (this.pending.get(id) === next) this.pending.delete(id);
    }
  }

  async write(id, state) {
    return writeJSON(path.join(this.folder(id), 'project.json'), state);
  }

  async update(id, change, { optional = false } = {}) {
    return this.run(id, async () => {
      const state = await this.read(id);
      if (!optional && !state.project) throw new Error('Project not found: ' + id);
      const result = await change(state);
      if (state.project && result !== false) await this.write(id, state);
      return result;
    });
  }

  async remove(id) {
    return this.run(id, async () => {
      const state = await this.read(id);
      if (!state.project) return [];
      const removed = path.join(this.directory, '.removed-' + randomUUID());
      await fs.rename(this.folder(id), removed);
      await syncDirectory(this.directory);
      // The project is no longer visible after the rename, including if the
      // process shuts down before deferred deletion completes.
      try {
        await fs.rm(removed, { recursive: true, force: true });
      } catch (error) {
        console.warn('Could not clear removed project directory:', error.message);
      }
      return state.links.map(link => link.scriptId);
    });
  }
}

module.exports = { ProjectStore, segment, emptyProject, readJSON, writeJSON, syncDirectory };
