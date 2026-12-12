const path = require('node:path');
const { Readable } = require('node:stream');
const { absolute, canonical, inside, openRegular, regularFile } = require('./file_io');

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
  '.pdf': 'application/pdf',
};
const managedFolders = ['assets', 'scratch-assets', 'file-fallback', 'print'];

function createManagedFiles(data) {
  const roots = managedFolders.map(folder => path.join(data, folder));

  async function dataPath(filename, options = {}) {
    let input = filename;
    if (options.relativeToLibrary === true) {
      if (typeof filename !== 'string' || path.isAbsolute(filename)) throw new Error('Expected a library-relative path');
      input = path.resolve(data, filename);
    } else if (options.relativeToLibrary !== undefined && options.relativeToLibrary !== false) {
      throw new Error('Unsupported library directory');
    }
    input = absolute(input);
    const root = roots.find(folder => inside(folder, input));
    if (!root) throw new Error('Path is outside the library file areas');
    const target = await canonical(input);
    if (!inside(root, target)) throw new Error('Path is outside the library file areas');
    return target;
  }

  async function serveAsset(request) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    if (url.protocol !== 'opendraft-asset:' || url.host !== 'local' || url.username || url.password || url.pathname !== '/' ||
        (origin && origin !== 'null') || !['GET', 'HEAD'].includes(request.method)) {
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
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': 'null',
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
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + info.size } });
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + info.size;
      status = 206;
    }
    headers['Content-Length'] = String(end - start + 1);
    if (request.method === 'HEAD' || !info.size) return new Response(null, { status, headers });
    const file = await openRegular(target);
    const stream = file.createReadStream({ start, end });
    return new Response(Readable.toWeb(stream), { status, headers });
  }

  return { roots, dataPath, serveAsset };
}

module.exports = { createManagedFiles };
