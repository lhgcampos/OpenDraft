const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { absolute, atomicWrite, canonical, regularFile, readBuffer, readBytes, readText, resolvedParent, statOrMissing, syncDirectory } = require('./file_io');
const { createFileAccess } = require('./file_access');
const { createManagedFiles } = require('./managed_files');
const { backupOriginal, listSourceBackups, readSourceBackup } = require('./source_backups');

const documentExtensions = new Set([
  '.odraft', '.fdx', '.fountain', '.fadein', '.highland', '.wdz', '.wdt', '.celtx', '.osf',
  '.pdf', '.txt', '.docx', '.rtf',
]);
const externalExtensions = new Set(['.fdx', '.fadein', '.osf', '.fountain', '.txt', '.highland', '.wdz', '.wdt', '.celtx']);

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

async function registerFilesIpc(handle, desktop = require('electron')) {
  const { app, dialog, shell } = desktop;
  const profile = await canonical(absolute(app.getPath('userData')));
  const data = path.join(profile, 'library');
  await fs.mkdir(data, { recursive: true, mode: 0o700 });
  if (!(await fs.lstat(data)).isDirectory()) throw new Error('Invalid library directory');
  const sourceBackups = path.join(data, 'source-backups');
  const documents = await canonical(absolute(app.getPath('documents')));
  const defaultBackupFolder = path.join(documents, 'OpenDraft Backups');
  const { grant, resolve: userPath } = await createFileAccess(profile, defaultBackupFolder);
  const { roots, dataPath, serveAsset } = createManagedFiles(data);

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

  handle('path:libraryDirectory', () => data);
  handle('path:documentsDirectory', () => documents);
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

  handle('libraryFile:exists', async (_window, { path: filename, options }) =>
    Boolean(await statOrMissing(await dataPath(filename, options))));
  handle('libraryFile:createDirectory', async (_window, { path: filename, options }) => {
    await fs.mkdir(await dataPath(filename, options), { recursive: options?.recursive === true, mode: 0o700 });
  });
  handle('libraryFile:read', async (_window, { path: filename, options }) =>
    readBytes(await dataPath(filename, options)));
  handle('libraryFile:readText', async (_window, { path: filename, options }) =>
    readText(await dataPath(filename, options)));
  handle('libraryFile:write', async (_window, { path: filename, options, contents }) =>
    atomicWrite(await dataPath(filename, options), getBytes(contents)));
  handle('libraryFile:writeText', async (_window, { path: filename, options, contents }) =>
    atomicWrite(await dataPath(filename, options), getText(contents)));
  handle('libraryFile:remove', async (_window, { path: filename, options }) => {
    const target = await dataPath(filename, options);
    if (roots.includes(target)) throw new Error('Cannot remove a library directory');
    await fs.rm(target, { recursive: options?.recursive === true });
  });

  const readUserText = async (_window, { path: filename }) => readText(await userPath(filename));
  handle('document:readText', readUserText);
  handle('document:read', async (_window, { path: filename }) => readBytes(await userPath(filename)));
  const saveText = (_window, { path: filename, contents, backup }) =>
    saveUserFile(filename, getText(contents), backup);
  handle('document:writeText', saveText);
  handle('document:write', (_window, { path: filename, contents, backup }) =>
    saveUserFile(filename, getBytes(contents), backup));
  handle('document:sameFile', async (_window, { first, second }) => {
    const previous = await statOrMissing(await userPath(first));
    const next = await statOrMissing(await userPath(second));
    return Boolean(sameEntry(previous, next));
  });
  handle('document:stat', async (_window, { path: filename }) => {
    const info = await statOrMissing(await userPath(filename));
    return {
      exists: Boolean(info), is_dir: info?.isDirectory() ?? false,
      size: info?.size ?? 0, modified_ms: Math.trunc(info?.mtimeMs ?? 0),
    };
  });
  handle('directory:ensure', async (_window, { path: filename }) => {
    await fs.mkdir(await userPath(filename), { recursive: true, mode: 0o700 });
  });
  handle('directory:probe', async (_window, { path: filename }) => {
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
  handle('directory:list', async (_window, { path: filename, extension }) => {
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
  handle('document:delete', async (_window, { path: filename }) => {
    const target = await userPath(filename);
    await withFileLock(target, async () => {
      if (target !== await userPath(filename)) throw new Error('The destination changed');
      await regularFile(target);
      // Deleting a linked file removes the selected directory entry. Saving
      // through that same symbolic link uses its canonical target instead.
      await fs.unlink(await resolvedParent(filename));
    });
  });
  handle('document:rename', async (_window, { from, to }) => {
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
  handle('document:reveal', async (_window, { path: filename }) =>
    shell.showItemInFolder(await userPath(filename)));
  handle('document:openPrintFile', async (_window, { path: filename }) => {
    const target = await dataPath(filename);
    if (!inside(path.join(data, 'print'), target) || path.extname(target).toLowerCase() !== '.pdf') {
      throw new Error('Only generated PDFs can be opened in a system viewer');
    }
    await regularFile(target);
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  });

  handle('sourceBackup:list', () => listSourceBackups(sourceBackups));
  handle('sourceBackup:read', (_window, { name }) => readSourceBackup(sourceBackups, name));

  return {
    serveAsset,
    async authorizeOpenPath(filename) {
      const selected = absolute(filename);
      if (!documentExtensions.has(path.extname(selected).toLowerCase())) throw new Error('Unsupported document type');
      await regularFile(await canonical(selected));
      return grant(selected);
    },
  };
}

module.exports = { registerFilesIpc };
