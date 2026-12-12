const { execFileSync } = require('node:child_process');
const { buildDistribution } = require('./build_desktop_distribution.cjs');

const diskImage = buildDistribution('dmg');
execFileSync('/usr/bin/hdiutil', ['verify', diskImage], { stdio: 'inherit' });
