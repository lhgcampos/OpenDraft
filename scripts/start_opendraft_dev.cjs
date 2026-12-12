#!/usr/bin/env node
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync, spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const prepareFlag = '--prepare-macos-shell';
const iconFilename = 'opendraft.icns';
const branding = {
  CFBundleName: 'OpenDraft',
  CFBundleDisplayName: 'OpenDraft',
  CFBundleIconFile: iconFilename,
};

function run(command, args) {
  execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

function prepareMacShell(cacheDir) {
  const executable = require('electron');
  const sourceApp = path.resolve(executable, '../../..');
  const destination = path.join(cacheDir, 'OpenDraft.app');
  const previous = path.join(cacheDir, 'previous.app');
  const receipt = path.join(cacheDir, 'fingerprint');
  const relativeExecutable = path.relative(sourceApp, executable);
  const icon = fs.readFileSync(path.join(root, 'resources', 'icons', iconFilename));
  const info = 'Contents/Info.plist';
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(branding)).update(icon)
    .update(fs.readFileSync(path.join(sourceApp, info)))
    .update(fs.readFileSync(executable)).digest('hex');
  if (fs.existsSync(previous)) {
    if (fs.existsSync(destination)) fs.rmSync(previous, { recursive: true });
    else fs.renameSync(previous, destination);
  }
  if (fs.existsSync(path.join(destination, relativeExecutable)) &&
      fs.existsSync(receipt) && fs.readFileSync(receipt, 'utf8') === fingerprint &&
      spawnSync('/usr/bin/codesign', ['--verify', '--strict', destination], { stdio: 'ignore' }).status === 0) return;

  const stage = fs.mkdtempSync(path.join(cacheDir, '.build-'));
  const replacement = path.join(stage, 'OpenDraft.app');
  try {
    run('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noacl', sourceApp, replacement]);
    fs.writeFileSync(path.join(replacement, 'Contents/Resources', iconFilename), icon);
    for (const [key, value] of Object.entries(branding)) {
      run('/usr/libexec/PlistBuddy', ['-c', `Set :${key} ${value}`, path.join(replacement, info)]);
    }
    run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', replacement]);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', replacement]);
    fs.rmSync(receipt, { force: true });
    if (fs.existsSync(destination)) fs.renameSync(destination, previous);
    try {
      fs.renameSync(replacement, destination);
    } catch (error) {
      if (fs.existsSync(previous)) fs.renameSync(previous, destination);
      throw error;
    }
    fs.writeFileSync(receipt, fingerprint, { mode: 0o600 });
    fs.rmSync(previous, { recursive: true, force: true });
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function desktopExecutable() {
  const executable = require('electron');
  if (process.platform !== 'darwin') return executable;
  const checkout = createHash('sha256').update(root).digest('hex').slice(0, 16);
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'OpenDraft', 'dev-shell', checkout);
  fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  run('/usr/bin/lockf', ['-k', '-t', '120', path.join(cacheDir, 'prepare.lock'),
    process.execPath, __filename, prepareFlag, cacheDir]);
  return path.join(cacheDir, 'OpenDraft.app', path.relative(path.resolve(executable, '../../..'), executable));
}

try {
  const args = process.argv.slice(2);
  if (args[0] === prepareFlag) {
    prepareMacShell(args[1]);
  } else {
    const child = spawn(desktopExecutable(), args.length ? args : ['.'], { cwd: root, stdio: 'inherit' });
    child.on('error', error => {
      console.error('Could not launch OpenDraft:', error.message);
      process.exitCode = 1;
    });
    child.on('exit', (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      else process.exitCode = code ?? 1;
    });
  }
} catch (error) {
  console.error('Could not prepare OpenDraft:', error.message);
  process.exitCode = 1;
}
