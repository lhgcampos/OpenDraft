const fs = require('node:fs/promises');
const path = require('node:path');
const { absolute, atomicWrite, canonical, inside, statOrMissing } = require('./file_io');

async function createFileAccess(profile, defaultBackupFolder) {
  const grantFile = path.join(profile, 'file-access.json');
  const grants = new Map();
  let grantWrites = Promise.resolve();
  if ((await statOrMissing(grantFile, false))?.isFile()) {
    const saved = JSON.parse(await fs.readFile(grantFile, 'utf8'));
    for (const { input, target, directory } of saved) {
      grants.set(absolute(input), { input, target: absolute(target), directory: directory === true });
    }
  }

  async function grant(filename, directory = false) {
    const input = absolute(filename);
    const target = await canonical(input);
    if (inside(profile, target) || target === path.parse(target).root) {
      throw new Error('Choose a document location outside the OpenDraft profile');
    }
    const existing = await statOrMissing(target);
    if (existing && (directory ? !existing.isDirectory() : !existing.isFile())) {
      throw new Error('The selected path is not an ordinary ' + (directory ? 'folder' : 'file'));
    }
    const old = grants.get(input);
    if (old?.target === target && old.directory === directory) return input;
    grants.set(input, { input, target, directory });
    grantWrites = grantWrites.catch(() => {}).then(() =>
      atomicWrite(grantFile, JSON.stringify([...grants.values()])));
    await grantWrites;
    return input;
  }

  async function resolve(filename) {
    const input = absolute(filename);
    const inBackup = inside(defaultBackupFolder, input);
    const candidates = [...grants.values()].filter(grant =>
      grant.directory ? inside(grant.input, input) : grant.input === input);
    if (candidates.length === 0 && !inBackup) {
      throw new Error('Choose this file or folder in OpenDraft before accessing it');
    }
    const target = await canonical(input);
    if (inside(profile, target)) throw new Error('The library has a separate file interface');
    if (inBackup && inside(defaultBackupFolder, target)) return target;
    for (const grant of candidates) {
      if (grant.directory ? inside(grant.target, target) : grant.target === target) return target;
    }
    throw new Error('Choose this file or folder in OpenDraft before accessing it');
  }

  return { grant, resolve };
}

module.exports = { createFileAccess };
