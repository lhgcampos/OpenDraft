const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const normalizePath = value => path.posix.normalize(value.replace(/\\/g, '/'));

function buildTimePluginEntries(value = process.env.OPENDRAFT_PLUGINS) {
  const entries = (value ?? '').split(path.delimiter).map(entry => entry.trim()).filter(Boolean)
    .map(entry => path.resolve(root, entry));
  const missing = entries.filter(entry => !fs.existsSync(entry));
  if (missing.length) throw new Error(`OPENDRAFT_PLUGINS entry does not exist: ${missing.join(', ')}`);
  return entries;
}

function pluginFileMatcher(roots, normalize = normalizePath, { dependencies = false } = {}) {
  const prefixes = roots.map(dir => normalize(dir).replace(/\/+$/, '') + '/');
  return file => {
    const id = normalize(file);
    if (!prefixes.some(prefix => id.startsWith(prefix))) return false;
    return id.includes('/node_modules/') === dependencies;
  };
}

function pluginRoot(entry) {
  for (let dir = path.dirname(entry); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return path.dirname(entry);
}

const SHARED_SINGLETON = /^(?:react|react-dom|react-i18next|i18next|react-router|react-router-dom|yjs|y-prosemirror|@tiptap\/[^/]+|prosemirror-[^/]+)(?:\/|$)/;
const isSharedSingleton = source => SHARED_SINGLETON.test(source);
const isBareImport = source => !/^(\.|\/|\\|[A-Za-z]:|virtual:|node:)/.test(source);

function buildTimePlugins(coreSource, entries = buildTimePluginEntries()) {
  const canonicalEntries = entries.map(entry => fs.realpathSync(entry));
  const roots = [...new Set(canonicalEntries.map(pluginRoot))].filter(dir => !coreSource.startsWith(dir + path.sep));
  const inPlugin = pluginFileMatcher(roots);
  const inPluginDependency = pluginFileMatcher(roots, normalizePath, { dependencies: true });
  const manualResolution = Symbol('renderer-plugin-resolve');

  return {
    name: 'opendraft-build-time-plugins',
    setup(build) {
      if (!canonicalEntries.length) return;
      build.onLoad({ filter: /registeredPlugins\.js$/ }, ({ path: file }) => {
        if (file !== path.join(coreSource, 'registeredPlugins.js')) return;
        return {
          contents: canonicalEntries.map(entry => `import ${JSON.stringify(normalizePath(entry))};`).join('\n'),
          resolveDir: root,
        };
      });
      build.onResolve({ filter: /^[^./]/ }, async args => {
        if (!args.importer || args.pluginData === manualResolution) return;
        const inSource = inPlugin(args.importer);
        if (inSource && args.path.startsWith('@core/')) {
          return build.resolve(path.join(coreSource, args.path.slice('@core/'.length)), {
            kind: args.kind, resolveDir: coreSource, pluginData: manualResolution,
          });
        }
        if (!isBareImport(args.path) || !(inSource || (inPluginDependency(args.importer) && isSharedSingleton(args.path)))) return;
        // Resolve app packages first so a plugin and its peer dependencies
        // always share the renderer's React, ProseMirror and i18next instances.
        const match = await build.resolve(args.path, { kind: args.kind, resolveDir: coreSource, pluginData: manualResolution });
        return match.errors.length ? undefined : match;
      });
    },
  };
}

module.exports = { buildTimePluginEntries, buildTimePlugins, isSharedSingleton, pluginFileMatcher };
