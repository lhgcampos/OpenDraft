const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atomicWrite, statOrMissing } = require('./file_io');

const backupName = /^\d+-\d+-(.+)$/s;
const sourceGroup = /^source-[a-f0-9]+(?:-\d+)?$/;

async function directoryEntries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    return [];
  }
}

async function listSourceBackups(root) {
  const metadata = await statOrMissing(root, false);
  if (!metadata) return [];
  if (!metadata.isDirectory()) throw new Error('Invalid source recovery directory');
  const result = [];
  async function list(dir, group, originalPath) {
    for (const entry of await directoryEntries(dir)) {
      const match = backupName.exec(entry.name);
      if (!entry.isFile() || !match) continue;
      const info = await statOrMissing(path.join(dir, entry.name), false);
      if (!info?.isFile()) continue;
      result.push({
        name: group ? group + '/' + entry.name : entry.name,
        originalName: originalPath ? path.basename(originalPath) : match[1],
        sourcePath: originalPath,
        modifiedAt: Math.trunc(info.mtimeMs),
        size: info.size,
      });
    }
  }

  await list(root, '', null);
  for (const entry of await directoryEntries(root)) {
    if (!entry.isDirectory() || !sourceGroup.test(entry.name)) continue;
    const directory = path.join(root, entry.name);
    const metadata = path.join(directory, '.source-path');
    const originalPath = (await statOrMissing(metadata, false))?.isFile()
      ? await fs.readFile(metadata, 'utf8') : null;
    await list(directory, entry.name, originalPath);
  }
  return result.sort((a, b) => b.modifiedAt - a.modifiedAt || b.name.localeCompare(a.name));
}

async function backupOriginal(root, filename, bytes) {
  const identity = createHash('sha256').update(filename).digest('hex');
  const group = path.join(root, 'source-' + identity);
  await fs.mkdir(group, { recursive: true, mode: 0o700 });
  if (await fs.realpath(group) !== group) throw new Error('Invalid source recovery directory');
  await atomicWrite(path.join(group, '.source-path'), filename);
  const saved = (await directoryEntries(group))
    .filter(entry => entry.isFile() && backupName.test(entry.name))
    .map(entry => path.join(group, entry.name))
    .sort((a, b) => b.localeCompare(a));
  if (saved[0] && (await fs.readFile(saved[0])).equals(bytes)) return;
  const name = Array.from(path.basename(filename)).slice(0, 52).join('').replace(/[^.\p{L}\p{N}-]/gu, '_');
  const timestamp = (BigInt(Date.now()) * 1000000n).toString();
  const destination = path.join(group, timestamp + '-' + process.hrtime.bigint() + '-' + name);
  await atomicWrite(destination, bytes);
  if (!(await fs.readFile(destination)).equals(bytes)) {
    throw new Error('Original backup verification failed');
  }
  for (const stale of saved.slice(4)) await fs.unlink(stale).catch(() => {});
}

async function readSourceBackup(root, name) {
  if (typeof name !== 'string' || /[\\\u0000-\u001f]/.test(name)) throw new Error('Invalid backup name');
  const parts = name.split('/');
  if (parts.length > 2 || !backupName.test(parts.at(-1)) ||
      (parts.length === 2 && !sourceGroup.test(parts[0]))) {
    throw new Error('Invalid backup name');
  }
  const filename = path.join(root, ...parts);
  if (await fs.realpath(filename) !== filename || !(await fs.lstat(filename)).isFile()) {
    throw new Error('Invalid source backup path');
  }
  return Uint8Array.from(await fs.readFile(filename));
}

module.exports = { backupOriginal, listSourceBackups, readSourceBackup };
