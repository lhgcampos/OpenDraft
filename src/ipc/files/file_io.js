const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function missing(error) {
  return error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
}

async function statOrMissing(filename, follow = true) {
  try {
    return await (follow ? fs.stat(filename) : fs.lstat(filename));
  } catch (error) {
    if (!missing(error)) throw error;
    return undefined;
  }
}

function absolute(input) {
  if (typeof input !== 'string' || !path.isAbsolute(input) || /[\u0000-\u001f]/.test(input)) {
    throw new Error('Expected an absolute file path');
  }
  if (process.platform === 'win32' &&
      (/^[/\\]{2}[?.][/\\]/.test(input) || input.slice(path.parse(input).root.length).includes(':'))) {
    throw new Error('Invalid Windows file path');
  }
  return path.normalize(input);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

async function canonical(filename) {
  try {
    return await fs.realpath(filename);
  } catch (error) {
    if (!missing(error)) throw error;
    // Resolve even the existing ancestors of a new export. A broken symlink
    // is never considered a missing file that may be created.
    if (await statOrMissing(filename, false)) throw error;
    const parent = path.dirname(filename);
    if (parent === filename) throw error;
    return path.join(await canonical(parent), path.basename(filename));
  }
}

async function resolvedParent(filename) {
  const input = absolute(filename);
  return path.join(await canonical(path.dirname(input)), path.basename(input));
}

async function syncDirectory(directory) {
  if (process.platform === 'win32') return;
  const folder = await fs.open(directory, 'r');
  try {
    await folder.sync();
  } catch (error) {
    if (error.code !== 'EINVAL' && error.code !== 'ENOTSUP') throw error;
  } finally {
    await folder.close();
  }
}

async function atomicWrite(dest, bytes, mode = 0o600, beforeReplace) {
  const parent = path.dirname(dest);
  const temporary = path.join(parent, '.opendraft-' + randomUUID() + '.tmp');
  try {
    const file = await fs.open(temporary, 'wx', mode);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    await beforeReplace?.();
    await fs.rename(temporary, dest);
    await syncDirectory(parent);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function regularFile(filename) {
  const info = await fs.lstat(filename);
  if (!info.isFile()) throw new Error('Expected an ordinary file');
  return info;
}

async function openRegular(filename) {
  const file = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error('Expected an ordinary file');
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

async function readBuffer(filename) {
  const file = await openRegular(filename);
  try {
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function readText(filename) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readBuffer(filename));
}

async function readBytes(filename) {
  return Uint8Array.from(await readBuffer(filename));
}


module.exports = { absolute, atomicWrite, canonical, inside, openRegular, readBuffer, readBytes, readText, regularFile, resolvedParent, statOrMissing, syncDirectory };
