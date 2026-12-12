const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const postcss = require('postcss');
const { rtlPlugins } = require('./renderer_rtl.cjs');
const { buildTimePlugins } = require('./renderer_plugins.cjs');

const root = path.resolve(__dirname, '..');
const html = path.join(root, 'src/index.html');
const desktop = !process.argv.includes('--web');
const dev = process.argv.includes('--dev');
const webTestFixtures = !desktop && process.argv.includes('--test-fixtures');
const target = process.env.BUILD_TARGET || (desktop ? 'chrome140' : 'safari15');
const outDirOption = process.argv.indexOf('--out-dir');
const explicitOutput = outDirOption === -1 ? null : process.argv[outDirOption + 1];
if (outDirOption !== -1 && (!explicitOutput || explicitOutput.startsWith('--'))) {
  throw new Error('--out-dir requires a directory');
}
const output = explicitOutput ? path.resolve(explicitOutput) : path.join(root, desktop ? 'src/generated' : 'dist/web');
const rendererSource = path.join(root, 'src/scripts/renderer');
const publicSource = path.join(root, 'src/public');

function moduleFile(relative) {
  for (const suffix of ['.js', '.jsx']) {
    const file = path.join(rendererSource, relative + suffix);
    if (existsSync(file)) return file;
  }
  throw new Error(`Missing renderer entry ${relative}`);
}

function rendererStyles() {
  return {
    name: 'opendraft-renderer-styles',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, async ({ path: file }) => ({
        contents: (await postcss(rtlPlugins()).process(await fs.readFile(file, 'utf8'), { from: file })).css,
        loader: 'css',
        resolveDir: path.dirname(file),
      }));
      build.onResolve({ filter: /^\/fonts\// }, ({ path: file }) => ({
        path: desktop ? `..${file}` : file,
        external: true,
      }));
    },
  };
}

async function copyManual(destination) {
  const manifestPath = 'user-manual/manifest.json';
  const manifest = JSON.parse(await fs.readFile(path.join(root, manifestPath), 'utf8'));
  const files = new Set([manifestPath, 'user-manual/style.css']);
  for (const { slug } of manifest.pages) {
    const name = `user-manual/${slug}`;
    files.add(name);
    const page = await fs.readFile(path.join(root, name), 'utf8');
    for (const [, image] of page.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) {
      if (image.startsWith('../images/')) files.add(image.slice(3));
      if (image.startsWith('screenshots/')) files.add(`user-manual/${image}`);
    }
  }
  for (const file of files) {
    const targetFile = path.join(destination, file);
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    await fs.copyFile(path.join(root, file), targetFile);
  }
}

async function copyRuntimeAssets(directory) {
  const assets = path.join(directory, 'assets');
  const onnxRuntime = path.join(path.dirname(require.resolve('@huggingface/transformers')), 'ort-wasm-simd-threaded.jsep.wasm');
  for (const [source, name] of [
    [require.resolve('harfbuzzjs/hb.wasm'), 'hb.wasm'],
    [require.resolve('harfbuzzjs/hb-subset.wasm'), 'hb-subset.wasm'],
    [onnxRuntime, path.basename(onnxRuntime)],
  ]) {
    await fs.copyFile(source, path.join(assets, name));
  }
  const worker = require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  const source = await fs.readFile(worker, 'utf8');
  const { code } = await esbuild.transform(source, { loader: 'js', target, minify: true, legalComments: 'inline' });
  await fs.writeFile(path.join(assets, 'pdf.worker.min.mjs'), code);
  const pdfPackage = path.dirname(require.resolve('pdfjs-dist/package.json'));
  for (const resource of ['standard_fonts', 'cmaps', 'wasm']) {
    await fs.cp(path.join(pdfPackage, resource), path.join(assets, 'pdf', resource), { recursive: true });
  }
}

async function main() {
  if (explicitOutput && existsSync(output) && (await fs.readdir(output)).length) {
    throw new Error('--out-dir must be a new or empty directory');
  }
  await fs.mkdir(path.dirname(output), { recursive: true });
  const staging = await fs.mkdtemp(path.join(path.dirname(output), '.renderer-build-'));
  try {
    const buildEnv = {
      DEV: String(dev),
      OPENDRAFT_API_BASE: process.env.OPENDRAFT_API_BASE || '',
      OPENDRAFT_COLLAB_WS_URL: process.env.OPENDRAFT_COLLAB_WS_URL || '',
      OPENDRAFT_CHANNEL: process.env.OPENDRAFT_CHANNEL || '',
    };
    await fs.cp(publicSource, staging, { recursive: true });
    await esbuild.build({
      absWorkingDir: root,
      entryPoints: {
        editor: moduleFile('main'),
        'kokoro-worker': moduleFile('services/tts/kokoroWorker'),
        'whisper-worker': moduleFile('addons/dictation/services/whisperWorker'),
          ...(webTestFixtures ? { 'browser-fixtures': moduleFile('test/browser-fixtures') } : {}),
      },
      outdir: path.join(staging, 'assets'),
      entryNames: '[name]',
      chunkNames: 'chunks/[name]-[hash]',
      assetNames: 'media/[name]-[hash]',
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: 'browser',
      target,
      jsx: 'automatic',
      minify: !dev,
      sourcemap: dev ? 'linked' : false,
      tsconfigRaw: { compilerOptions: { useDefineForClassFields: true, verbatimModuleSyntax: true } },
      external: ['node:*', 'fs', 'path', 'url'],
      define: {
        OPENDRAFT_BUILD_ENV: JSON.stringify(buildEnv),
        'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production'),
      },
      loader: { '.wasm': 'file', '.svg': 'file', '.png': 'file', '.ico': 'file', '.woff2': 'file' },
      plugins: [rendererStyles(), buildTimePlugins(rendererSource)],
    });
    await copyRuntimeAssets(staging);
    if (desktop) {
      await copyManual(staging);
    } else {
      // The web server serves the same HTML at each React Router route.
      const template = await fs.readFile(html, 'utf8');
      await fs.writeFile(path.join(staging, 'index.html'), template
        .replace(/^    <meta http-equiv="Content-Security-Policy".*\n/m, '')
        .replaceAll('./generated/', '/'));
    }
    await fs.chmod(staging, 0o755);
    await fs.rm(output, { recursive: true, force: true });
    await fs.rename(staging, output);
    console.log(`Built ${desktop ? 'desktop' : 'web'} renderer at ${path.relative(root, output)}`);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
