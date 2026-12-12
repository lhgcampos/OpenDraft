const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const platform = process.argv[2];
if (platform !== 'mac' && platform !== 'win') throw new Error('Expected mac or win');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
// Build and sign outside the checkout. macOS File Provider can duplicate
// generated assets and attach Finder metadata to binaries in synced folders.
const staging = mkdtempSync(path.join(tmpdir(), 'opendraft-package-'));
const renderer = path.join(staging, 'renderer');
const packaging = path.join(staging, 'output');
const config = path.join(staging, 'electron-builder.json');
try {
  execFileSync(process.execPath, [
    process.env.npm_execpath, 'run', 'build:renderer', '--', '--outDir', renderer,
  ], { cwd: root, stdio: 'inherit' });
  writeFileSync(config, JSON.stringify({
    extends: 'file:' + path.join(root, 'electron-builder.yml'),
    directories: { output: packaging },
    files: [{ from: renderer, to: 'frontend/dist' }],
  }));
  execFileSync(process.execPath, [
    require.resolve('electron-builder/out/cli/cli.js'),
    ...(platform === 'mac' ? ['--mac', 'zip', '--arm64'] : ['--win', 'nsis', '--x64']),
    '--publish', 'never', '--config', config,
  ], { cwd: root, stdio: 'inherit' });
  const extension = platform === 'mac' ? '-mac-arm64.zip' : '-win-x64.exe';
  const [archive] = readdirSync(packaging).filter(filename => filename.endsWith(extension));
  if (!archive) throw new Error('Electron Builder did not produce an artifact ending in ' + extension);
  mkdirSync(output, { recursive: true });
  const stagedArchive = path.join(output, '.' + archive + '.' + process.pid + '.tmp');
  try {
    copyFileSync(path.join(packaging, archive), stagedArchive);
    renameSync(stagedArchive, path.join(output, archive));
  } finally {
    rmSync(stagedArchive, { force: true });
  }
  console.log(path.join(output, archive));
} finally {
  rmSync(staging, { recursive: true, force: true });
}
