const { execFileSync } = require('node:child_process');
const { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const pkg = require('../package.json');

const root = path.resolve(__dirname, '..');
const builder = require.resolve('electron-builder/out/cli/cli.js');

function buildDistribution(target) {
  const supported = {
    dmg: ['--mac', 'dmg', '--arm64'],
    'mac-dir': ['--mac', 'dir', '--arm64'],
    'win-dir': ['--win', 'dir', '--x64'],
  };
  if (!Object.hasOwn(supported, target)) throw new Error('Unknown desktop distribution target');
  const work = mkdtempSync(path.join(tmpdir(), 'opendraft-package-'));
  const generated = path.join(work, 'generated');
  const temporaryOutput = path.join(work, 'output');
  const config = path.join(work, 'electron-builder.json');
  try {
    execFileSync(process.execPath, ['scripts/build_renderer_assets.cjs', '--out-dir', generated], {
      cwd: root, stdio: 'inherit',
    });
    writeFileSync(config, JSON.stringify({
      ...pkg.build,
      directories: { ...pkg.build.directories, output: temporaryOutput },
      files: [...pkg.build.files, '!src/generated/**', { from: generated, to: 'src/generated' }],
    }));
    execFileSync(process.execPath, [builder, ...supported[target], '--publish', 'never', '--config', config], {
      cwd: root, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
    });
    const name = target === 'dmg'
      ? readdirSync(temporaryOutput).find(filename => filename.endsWith('-mac-arm64.dmg'))
      : target === 'mac-dir' ? 'mac-arm64' : 'win-unpacked';
    if (!name) throw new Error('The expected OpenDraft artifact was not generated.');
    // macOS file providers can add metadata that invalidates a signed .app.
    // Keep unpacked Mac bundles on the local temporary volume by default.
    const output = process.env.OPENDRAFT_DIST_DIR
      ? path.resolve(process.env.OPENDRAFT_DIST_DIR)
      : target === 'mac-dir' ? mkdtempSync(path.join(tmpdir(), 'opendraft-dist-')) : path.join(root, 'dist');
    mkdirSync(output, { recursive: true });
    const artifact = path.join(output, name);
    const built = path.join(temporaryOutput, name);
    if (target === 'dmg') {
      copyFileSync(built, artifact);
    } else {
      if (target === 'mac-dir') {
        execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', path.join(built, 'OpenDraft.app')]);
      }
      rmSync(artifact, { force: true, recursive: true });
      if (target === 'mac-dir') {
        execFileSync('/usr/bin/ditto', ['--noextattr', '--norsrc', '--noacl', built, artifact]);
        execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', path.join(artifact, 'OpenDraft.app')]);
      } else {
        cpSync(built, artifact, { recursive: true, verbatimSymlinks: true });
      }
    }
    console.log(artifact);
    return artifact;
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
}

if (require.main === module) buildDistribution(process.argv[2]);

module.exports = { buildDistribution };
