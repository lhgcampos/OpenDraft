const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { Readable } = require('node:stream');
const { copyDatabase, registerDatabase } = require('./database.cjs');

const legacyIdentifier = 'com.proteus.opendraft';
const managedFolders = ['assets', 'scratch-assets', 'file-fallback', 'print'];
const documentExtensions = new Set([
  '.odraft', '.fdx', '.fountain', '.fadein', '.highland', '.wdz', '.wdt', '.celtx', '.osf',
  '.pdf', '.txt', '.docx', '.rtf',
]);
const externalExtensions = new Set(['.fdx', '.fadein', '.osf', '.fountain', '.txt', '.highland', '.wdz', '.wdt', '.celtx']);
const mediaTypes = {
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.webp': 'image/webp',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};
const backupName = /^\d+-\d+-(.+)$/s;
const sourceGroup = /^source-[a-f0-9]+(?:-\d+)?$/;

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

async function directoryEntries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (!missing(error)) throw error;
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

async function createLibrary(app, profile, importLegacy) {
  const library = path.join(profile, 'library');
  await fs.mkdir(profile, { recursive: true, mode: 0o700 });
  const existing = await statOrMissing(library, false);
  if (existing) {
    if (!existing.isDirectory()) throw new Error('Invalid library directory');
    return library;
  }

  if (!importLegacy) {
    await fs.mkdir(library, { mode: 0o700 });
    return library;
  }

  const config = path.join(app.getPath('appData'), legacyIdentifier);
  const data = process.platform === 'linux'
    ? path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local/share'), legacyIdentifier)
    : config;
  const staging = path.join(profile, 'library-import-' + randomUUID());
  await fs.mkdir(staging, { mode: 0o700 });
  try {
    const previousDb = path.join(config, 'opendraft.db');
    if ((await statOrMissing(previousDb, false))?.isFile()) {
      await copyDatabase(previousDb, path.join(staging, 'opendraft.db'));
    }
    for (const folder of ['assets', 'scratch-assets', 'file-fallback', 'source-backups']) {
      const from = path.join(data, folder);
      if (!(await statOrMissing(from, false))?.isDirectory()) continue;
      await fs.cp(from, path.join(staging, folder), {
        recursive: true,
        filter: async item => {
          const info = await fs.lstat(item);
          return info.isFile() || info.isDirectory();
        },
      });
    }
    await fs.rename(staging, library);
    await syncDirectory(profile);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
  return library;
}

function dialogOptions(options) {
  const { title, defaultPath, filters } = options;
  return { title, defaultPath, filters };
}

function getBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value) && value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    return Uint8Array.from(value);
  }
  throw new Error('Invalid binary contents');
}

function getText(value) {
  if (typeof value !== 'string') throw new Error('Expected text contents');
  return value;
}

function sameEntry(a, b) {
  return a && b && a.dev === b.dev && a.ino === b.ino;
}

async function registerStorage(handle, { importLegacy = true } = {}, desktop = require('electron')) {
  const { app, dialog, shell } = desktop;
  const profile = await canonical(absolute(app.getPath('userData')));
  const data = await createLibrary(app, profile, importLegacy);
  const sourceBackups = path.join(data, 'source-backups');
  const documents = await canonical(absolute(app.getPath('documents')));
  const defaultBackupFolder = path.join(documents, 'OpenDraft Backups');
  const roots = managedFolders.map(folder => path.join(data, folder));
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

  async function userPath(filename) {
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

  async function dataPath(filename, options = {}) {
    let input = filename;
    if (options.baseDir === 'AppData') {
      if (typeof filename !== 'string' || path.isAbsolute(filename)) throw new Error('Expected a library-relative path');
      input = path.resolve(data, filename);
    } else if (options.baseDir !== undefined) {
      throw new Error('Unsupported library directory');
    }
    input = absolute(input);
    const root = roots.find(folder => inside(folder, input));
    if (!root) throw new Error('Path is outside the library file areas');
    const target = await canonical(input);
    if (!inside(root, target)) throw new Error('Path is outside the library file areas');
    return target;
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

  const pending = new Map();
  async function withFileLock(target, action) {
    const previous = pending.get(target) || Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    pending.set(target, next);
    try {
      return await next;
    } finally {
      if (pending.get(target) === next) pending.delete(target);
    }
  }

  async function saveUserFile(filename, bytes, backup) {
    const target = await userPath(filename);
    await withFileLock(target, async () => {
      if (target !== await userPath(filename)) throw new Error('The destination changed');
      const old = await statOrMissing(target, false);
      if (old && !old.isFile()) throw new Error('Expected an ordinary file');
      const protectOriginal = old && backup !== false && externalExtensions.has(path.extname(target).toLowerCase());
      await atomicWrite(target, bytes, old ? old.mode & 0o777 : 0o600, async () => {
        const current = await statOrMissing(target, false);
        if (Boolean(old) !== Boolean(current) ||
            (old && (!sameEntry(old, current) || old.mtimeMs !== current.mtimeMs || old.size !== current.size))) {
          throw new Error('The original changed during save. Reopen it before overwriting.');
        }
        if (!protectOriginal) return;
        const original = await readBuffer(target);
        if (!Buffer.from(bytes).equals(original)) await backupOriginal(sourceBackups, target, original);
        if (!(await readBuffer(target)).equals(original)) {
          throw new Error('The original changed during save. Reopen it before overwriting.');
        }
      });
    });
  }

  handle('path:appDataDir', () => data);
  handle('path:documentDir', () => documents);
  handle('path:join', (_window, { parts }) => {
    if (!Array.isArray(parts) || !parts.every(part => typeof part === 'string')) throw new Error('Invalid path parts');
    return path.join(...parts);
  });

  handle('dialog:open', async (window, { options = {} }) => {
    const { directory, multiple } = options;
    const properties = [directory ? 'openDirectory' : 'openFile'];
    if (multiple) properties.push('multiSelections');
    if (directory) properties.push('createDirectory');
    const result = await dialog.showOpenDialog(window, { ...dialogOptions(options), properties });
    if (result.canceled || result.filePaths.length === 0) return null;
    const approved = await Promise.all(result.filePaths.map(file => grant(file, directory === true)));
    return multiple ? approved : approved[0];
  });
  handle('dialog:save', async (window, { options = {} }) => {
    const result = await dialog.showSaveDialog(window, { ...dialogOptions(options), properties: ['createDirectory'] });
    if (result.canceled || !result.filePath) return null;
    return grant(result.filePath);
  });
  handle('dialog:confirm', async (window, { message, options = {} }) => {
    const { title, kind, okLabel, cancelLabel } = options;
    const type = ['error', 'warning', 'info'].includes(kind) ? kind : 'question';
    const { response } = await dialog.showMessageBox(window, {
      title, type, message, buttons: [okLabel || 'OK', cancelLabel || 'Cancel'], defaultId: 0, cancelId: 1,
    });
    return response === 0;
  });

  handle('fs:exists', async (_window, { path: filename, options }) =>
    Boolean(await statOrMissing(await dataPath(filename, options))));
  handle('fs:mkdir', async (_window, { path: filename, options }) => {
    await fs.mkdir(await dataPath(filename, options), { recursive: options?.recursive === true, mode: 0o700 });
  });
  handle('fs:readFile', async (_window, { path: filename, options }) =>
    readBytes(await dataPath(filename, options)));
  handle('fs:readTextFile', async (_window, { path: filename, options }) =>
    readText(await dataPath(filename, options)));
  handle('fs:writeFile', async (_window, { path: filename, options, contents }) =>
    atomicWrite(await dataPath(filename, options), getBytes(contents)));
  handle('fs:writeTextFile', async (_window, { path: filename, options, contents }) =>
    atomicWrite(await dataPath(filename, options), getText(contents)));
  handle('fs:remove', async (_window, { path: filename, options }) => {
    const target = await dataPath(filename, options);
    if (roots.includes(target)) throw new Error('Cannot remove a library directory');
    await fs.rm(target, { recursive: options?.recursive === true });
  });

  const readUserText = async (_window, { path: filename }) => readText(await userPath(filename));
  handle('read_text_file', readUserText);
  handle('read_text_path', readUserText);
  handle('read_binary_file', async (_window, { path: filename }) => readBytes(await userPath(filename)));
  const saveText = (_window, { path: filename, contents, backup }) =>
    saveUserFile(filename, getText(contents), backup);
  handle('save_text_to_path', saveText);
  handle('save_text_atomic', saveText);
  handle('save_binary_to_path', (_window, { path: filename, contents, backup }) =>
    saveUserFile(filename, getBytes(contents), backup));
  handle('same_file_path', async (_window, { first, second }) => {
    const previous = await statOrMissing(await userPath(first));
    const next = await statOrMissing(await userPath(second));
    return Boolean(sameEntry(previous, next));
  });
  handle('stat_path', async (_window, { path: filename }) => {
    const info = await statOrMissing(await userPath(filename));
    return {
      exists: Boolean(info), is_dir: info?.isDirectory() ?? false,
      size: info?.size ?? 0, modified_ms: Math.trunc(info?.mtimeMs ?? 0),
    };
  });
  handle('ensure_dir', async (_window, { path: filename }) => {
    await fs.mkdir(await userPath(filename), { recursive: true, mode: 0o700 });
  });
  handle('probe_directory', async (_window, { path: filename }) => {
    let target;
    let exists = false;
    let is_dir = false;
    try {
      target = await userPath(filename);
      const info = await statOrMissing(target);
      exists = Boolean(info);
      is_dir = info?.isDirectory() ?? false;
      if (!is_dir) return { exists, is_dir, writable: false, error: exists ? 'Not a folder' : 'Folder missing' };
      const probe = path.join(target, '.opendraft-probe-' + randomUUID());
      await fs.writeFile(probe, '', { flag: 'wx', mode: 0o600 });
      await fs.unlink(probe);
      return { exists, is_dir, writable: true, error: null };
    } catch (error) {
      return { exists, is_dir, writable: false, error: error.message };
    }
  });
  handle('list_dir_entries', async (_window, { path: filename, extension }) => {
    const target = await userPath(filename);
    const wanted = typeof extension === 'string' ? '.' + extension.replace(/^\./, '').toLowerCase() : null;
    const items = await fs.readdir(target, { withFileTypes: true });
    const result = [];
    for (const item of items) {
      if (wanted && path.extname(item.name).toLowerCase() !== wanted) continue;
      const relative = path.join(filename, item.name);
      try {
        const info = await fs.stat(await userPath(relative));
        if (!info.isDirectory() && !info.isFile()) continue;
        result.push({
          name: item.name, path: relative, is_dir: info.isDirectory(),
          size: info.size, modified_ms: Math.trunc(info.mtimeMs),
        });
      } catch {
        // A stale entry or a symbolic link out of a granted folder is skipped.
      }
    }
    return result;
  });
  handle('delete_file', async (_window, { path: filename }) => {
    const target = await userPath(filename);
    await withFileLock(target, async () => {
      if (target !== await userPath(filename)) throw new Error('The destination changed');
      await regularFile(target);
      // Deleting a linked file removes the selected directory entry. Saving
      // through that same symbolic link uses its canonical target instead.
      await fs.unlink(await resolvedParent(filename));
    });
  });
  handle('rename_path', async (_window, { from, to }) => {
    const src = await userPath(from);
    const resolved = await userPath(to);
    const rename = async () => {
      if (src !== await userPath(from) || resolved !== await userPath(to)) {
        throw new Error('The source or destination changed');
      }
      await regularFile(src);
      const original = await resolvedParent(from);
      const dest = await resolvedParent(to);
      const sourceInfo = await fs.lstat(original);
      const destInfo = await statOrMissing(dest, false);
      if (destInfo) {
        if (original === dest) return;
        // Preserve the requested case on case-insensitive volumes.
        if (original.toLowerCase() !== dest.toLowerCase() || !sameEntry(sourceInfo, destInfo)) {
          throw new Error('A file with this name already exists');
        }
        await fs.rename(original, dest);
        return;
      }
      const folder = path.dirname(dest);
      await fs.mkdir(folder, { recursive: true, mode: 0o700 });
      if (sourceInfo.isSymbolicLink()) {
        // A relative symlink must keep the same base directory when renamed.
        if (folder !== path.dirname(original)) throw new Error('Move the symbolic link using the file manager');
        await fs.symlink(await fs.readlink(original), dest, 'file');
      } else if (sourceInfo.isFile()) {
        try {
          // A hard link publishes the new name atomically and fails if a file
          // appeared after the existence check.
          await fs.link(original, dest);
        } catch (error) {
          if (!['EPERM', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error;
          await fs.copyFile(original, dest, constants.COPYFILE_EXCL);
          const copy = await fs.open(dest, 'r+');
          try {
            await copy.sync();
          } finally {
            await copy.close();
          }
        }
      } else {
        throw new Error('Expected an ordinary file');
      }
      await syncDirectory(folder);
      await fs.unlink(original);
      await syncDirectory(path.dirname(original));
    };
    const [first, second] = [src, resolved].sort();
    await withFileLock(first, () => first === second ? rename() : withFileLock(second, rename));
  });
  handle('reveal_path', async (_window, { path: filename }) =>
    shell.showItemInFolder(await userPath(filename)));
  handle('opener:openPath', async (_window, { path: filename }) => {
    const target = await dataPath(filename);
    if (!inside(path.join(data, 'print'), target) || path.extname(target).toLowerCase() !== '.pdf') {
      throw new Error('Only generated PDFs can be opened in a system viewer');
    }
    await regularFile(target);
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  });

  handle('list_source_backups', () => listSourceBackups(sourceBackups));
  handle('read_source_backup', (_window, { name }) => readSourceBackup(sourceBackups, name));

  async function serveAsset(request) {
    const url = new URL(request.url);
    const origin = request.initiatorOrigin;
    if ((origin && origin !== 'app://opendraft') || !['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 403 });
    }
    let target;
    let info;
    try {
      target = await dataPath(url.searchParams.get('path'));
      if (inside(path.join(data, 'print'), target)) return new Response(null, { status: 404 });
      info = await regularFile(target);
    } catch {
      return new Response(null, { status: 404 });
    }
    const headers = {
      'Content-Type': mediaTypes[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
    };
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    const range = request.headers.get('range');
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && (match[1] || match[2])) {
        if (match[1]) {
          start = Number(match[1]);
          if (match[2]) end = Math.min(end, Number(match[2]));
        } else {
          start = Math.max(0, info.size - Number(match[2]));
        }
      } else {
        start = info.size;
      }
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + info.size } });
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + info.size;
      status = 206;
    }
    headers['Content-Length'] = String(end - start + 1);
    if (request.method === 'HEAD' || !info.size) return new Response(null, { status, headers });
    const file = await openRegular(target);
    const stream = file.createReadStream({ start, end });
    return new Response(Readable.toWeb(stream), { status, headers });
  }

  const close = registerDatabase(handle, path.join(data, 'opendraft.db'));
  return {
    close,
    serveAsset,
    async authorizeOpenPath(filename) {
      const selected = absolute(filename);
      if (!documentExtensions.has(path.extname(selected).toLowerCase())) throw new Error('Unsupported document type');
      await regularFile(await canonical(selected));
      return grant(selected);
    },
  };
}

module.exports = { registerStorage };
