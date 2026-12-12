const { execFileSync } = require('node:child_process');
const { readFileSync, existsSync } = require('node:fs');
const { isBuiltin } = require('node:module');
const path = require('node:path');
const { parse } = require('@babel/parser');

const root = path.resolve(__dirname, '..');
const renderer = 'src/scripts/renderer/';
const shared = 'src/shared/';
const baselineFile = 'scripts/architecture-baseline.json';
const javascript = /\.[cm]?jsx?$/;
const testFile = /(?:\.(?:test|spec)\.[cm]?jsx?$|\/(?:__tests__|__snapshots__|test|test-fixtures)\/)/;
const retiredTool = /^(?:@(?:vitejs|tauri-apps|capacitor|capacitor-community)\/[^/]+|vite(?:-plugin-[^/]+)?|tauri)$/i;
const retiredDependency = /^(?:@(?:hocuspocus|huggingface)\/[^/]+|@tiptap\/extension-collaboration(?:-cursor)?|yjs|y-prosemirror|y-protocols|kokoro-js)$/;
const retiredRenderer = /^(?:addons\/dictation\/|plugins\/|services\/tts\/|(?:components\/(?:Auth(?:Bootstrap|Gate|Indicator)|BeatBoard|CharacterProfiles|MergeConflictDialog|(?:Series)?ReportsDialog|ReportBrowser)|services\/(?:authedFetch|collabAuth|collabSync|cloudApi|localLocations|offlineCloud(?:Store)?)|stores\/locationStore)\.[cm]?jsx?$)/;
const retiredPlatformDirectory = /^(?:src-tauri|android|ios|fastlane|backend|collab-server|deploy|landing|build-plugins)\//i;
const retiredPlatformConfig = /(?:^|\/)(?:vite\.config\.[^/]+|tauri\.conf\.[^/]+|capacitor\.config\.[^/]+|Cargo\.toml|Cargo\.lock|Dockerfile[^/]*|\.dockerignore)$/i;
const retiredServiceScripts = /^(?:setup_auth_env|start_backend|start_collab|start_demo|start_frontend)\.sh$/;
const platformSource = /\.(?:[cm]?jsx?|[cm]?tsx?|py|rs|java|kt|swift|sh|html|ya?ml|toml|json|gradle)$|(?:^|\/)(?:Fastfile|Appfile|Gemfile|Procfile)$/i;
const platformReference = /(?:^|[\s/])(?:vite|tauri(?:-build)?|cargo|rustc|capacitor|cap)(?=$|[\s/])/i;

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

function read(file) {
  return readFileSync(path.join(root, file), 'utf8');
}

function walk(node, visit) {
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) if (child?.type) walk(child, visit);
    } else if (value?.type) {
      walk(value, visit);
    }
  }
}

function property(node) {
  return node.key
    ? node.key.name ?? node.key.value
    : node.computed ? node.property?.value : node.property?.name;
}

function moduleReference(node) {
  if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type)) {
    return [node.source?.value, true];
  }
  if (node.type === 'ImportExpression') return [node.source.value, false];
  if (node.type === 'CallExpression' && node.callee.name === 'require') {
    return [node.arguments[0]?.value, true];
  }
  return [];
}

function localModule(file, specifier, files) {
  if (!specifier.startsWith('.')) return undefined;
  const base = path.posix.join(path.posix.dirname(file), specifier);
  return [base, ...['.js', '.jsx', '.cjs', '.mjs'].flatMap(suffix =>
    [base + suffix, base + '/index' + suffix])].find(candidate => files.has(candidate));
}

function processLayer(file) {
  if (file.startsWith(renderer)) return 'renderer';
  if (file.startsWith(shared)) return 'shared';
  if (file.startsWith('src/preload/') || /^src\/preload(?:_ipc_allowlist)?\.js$/.test(file)) return 'preload';
  return 'main';
}

function checkCycles(graph, report) {
  // An edge is part of a cycle when its target can reach its source. Record
  // edges so creating a new loop inside an existing cycle also fails.
  function reaches(from, goal, seen) {
    if (from === goal) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return [...(graph.get(from) ?? [])].some(next => reaches(next, goal, seen));
  }
  for (const [file, targets] of graph) {
    for (const target of targets) {
      if (reaches(target, file, new Set())) report('cycle', file, target);
    }
  }
}

function inspect() {
  const files = new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0').filter(file => file && existsSync(path.join(root, file))));
  const graph = new Map();
  const unsandboxedOptions = new Map();
  const findings = new Set();
  const report = (rule, file, detail) => findings.add([rule, file, detail].filter(Boolean).join(' | '));
  const manifest = JSON.parse(read('package.json'));
  if (manifest.main !== 'src/main.js' ||
      manifest.scripts.prestart !== 'node scripts/build_renderer_assets.cjs' ||
      manifest.scripts.start !== 'node scripts/start_opendraft_dev.cjs .' ||
      !manifest.devDependencies.electron || !manifest.devDependencies.esbuild || !manifest.devDependencies['@tiptap/core']) {
    report('entry-point', 'package.json', 'npm start, Electron, esbuild and TipTap');
  }

  for (const file of files) {
    if (retiredPlatformConfig.test(file) || retiredServiceScripts.test(file) || file.endsWith('.rs') ||
        (retiredPlatformDirectory.test(file) && platformSource.test(file))) report('retired-platform-file', file);

    if (path.posix.basename(file) === 'package.json') {
      const pkg = JSON.parse(read(file));
      for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
        for (const dep of Object.keys(pkg[section] ?? {})) {
          if (retiredTool.test(dep)) report('retired-tool', file, dep);
          if (retiredDependency.test(dep)) report('retired-dependency', file, dep);
          if (/^@?lino(?:\/|$)/i.test(dep) || /^file:.*lino/i.test(pkg[section][dep])) {
            report('lino-dependency', file, dep);
          }
        }
      }
      for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
        if (platformReference.test(command)) report('retired-tool-script', file, name);
        if (/^(?:build|dev|start|serve):(?:web|mobile|android|ios)$/.test(name)) {
          report('retired-platform-script', file, name);
        }
      }
    }

    if (!file.startsWith('src/') || !javascript.test(file) || testFile.test(file)) continue;
    const layer = processLayer(file);
    const program = parse(read(file), { sourceType: 'unambiguous', createImportExpressions: true, plugins: ['jsx'] });
    const targets = new Set();
    graph.set(file, targets);
    walk(program, node => {
      if (file === 'src/preload/library_bridge.js' && node.type === 'StringLiteral' && /^sync[A-Z]/.test(node.value)) {
        report('retired-device-sync-operation', file, node.value);
      }
      const [specifier, eager] = moduleReference(node);
      if (typeof specifier === 'string') {
        const packageName = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
        const target = localModule(file, specifier, files);
        if (retiredTool.test(packageName)) report('retired-tool-import', file, packageName);
        if (retiredDependency.test(packageName)) report('retired-package-import', file, packageName);
        if ((layer === 'renderer' || layer === 'shared') &&
            (packageName === 'electron' || isBuiltin(specifier))) {
          report(`privileged-${layer}-import`, file, specifier);
        }
        if (target?.startsWith('src/') && !target.startsWith(shared) && processLayer(target) !== layer) {
          report('cross-process-import', file, target);
        }
        if (target && layer === 'renderer' && target.startsWith(renderer) && retiredRenderer.test(target.slice(renderer.length))) {
          report('retired-feature-import', file, target);
        }
        if (eager && target && javascript.test(target)) targets.add(target);
      }
      if (node.type === 'Identifier') {
        if (node.name === 'ipcMain' && !['src/main.js', 'src/ipc/register_ipc.js'].includes(file)) {
          report('ipc-registration-owner', file);
        }
        if (node.name === 'ipcRenderer' && !['src/preload.js', 'src/preload_ipc_allowlist.js'].includes(file)) {
          report('ipc-renderer-owner', file);
        }
        if (node.name === 'exposeInMainWorld' && file !== 'src/preload.js') report('preload-owner', file);
      }
      if (['MemberExpression', 'OptionalMemberExpression', 'ObjectProperty'].includes(node.type)) {
        const name = property(node);
        if (node.object?.name === 'ipcMain' && file !== 'src/ipc/register_ipc.js') {
          report('ipc-registration-owner', file, name);
        }
        if (node.object?.name === 'ipcRenderer' && file !== 'src/preload_ipc_allowlist.js') {
          report('ipc-renderer-owner', file, name);
        }
        if (layer === 'renderer' && node.object?.name === 'window' && name === 'openDraft' &&
            file !== renderer + 'desktop/bridge.js') report('bridge-owner', file);
        if (layer === 'renderer' && /^(?:writeDocument(?:Text)?|libraryScript(?:Create|Save))$/.test(name)) {
          report('document-write-owner', file, name);
        }
        const value = node.value?.value;
        if (layer === 'main' && ((value === true && ['nodeIntegration', 'nodeIntegrationInSubFrames',
          'nodeIntegrationInWorker', 'allowRunningInsecureContent', 'webviewTag'].includes(name)) ||
          (value === false && ['contextIsolation', 'webSecurity'].includes(name)))) {
          report('window-security', file, name);
        }
        if (layer === 'main' && name === 'sandbox' && value === false) {
          // Keep each exception visible, even when both windows share a module.
          const total = (unsandboxedOptions.get(file) ?? 0) + 1;
          unsandboxedOptions.set(file, total);
          report('unsandboxed-window', file, String(total));
        }
      }
    });
  }
  checkCycles(graph, report);
  return [...findings].sort();
}

function main() {
  const findings = inspect();
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(findings, null, 2));
    return;
  }

  const allowed = new Set(JSON.parse(read(baselineFile)));
  const current = new Set(findings);
  const unexpected = findings.filter(finding => !allowed.has(finding));
  const stale = [...allowed].filter(finding => !current.has(finding));
  // In CI compare with the base of the change so editing the baseline cannot
  // authorize a regression. The initial OD-001 commit establishes it.
  const base = process.env.OPENDRAFT_ARCHITECTURE_BASE;
  if (base && /^[a-f0-9]{40}$/.test(base) && !/^0+$/.test(base)) {
    const baseFiles = git('ls-tree', '--name-only', base, '--', baselineFile);
    if (baseFiles.trim()) {
      const previous = new Set(JSON.parse(git('show', base + ':' + baselineFile)));
      for (const entry of allowed) if (!previous.has(entry)) unexpected.push(entry);
    }
  }
  if (unexpected.length || stale.length) {
    for (const violation of new Set(unexpected)) console.error('New violation:', violation);
    for (const violation of stale) console.error('Remove resolved violation from baseline:', violation);
    process.exitCode = 1;
  } else {
    console.log(`Architecture checks passed (${allowed.size} recorded exceptions).`);
  }
}

main();
