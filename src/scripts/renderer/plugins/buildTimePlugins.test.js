import { describe, it } from 'node:test';
import { expect } from 'expect';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { buildTimePluginEntries, buildTimePlugins, isSharedSingleton, pluginFileMatcher } from '../../../../scripts/renderer_plugins.cjs';

const coreSource = path.join(import.meta.dirname, '..');
const registry = path.join(coreSource, 'registeredPlugins.js');
const windowsNormalize = value => path.posix.normalize(value.replace(/\\/g, '/'));

describe('build-time plugin files', () => {
  it('matches forward-slash module IDs against a Windows root', () => {
    const inPlugin = pluginFileMatcher(['C:\\work\\OD-Sidekick'], windowsNormalize);
    expect(inPlugin('C:/work/OD-Sidekick/src/register.js')).toBe(true);
    expect(inPlugin('C:\\work\\OD-Sidekick\\src\\panel.jsx')).toBe(true);
    expect(inPlugin('C:/work/OD-Sidekick-other/src/x.js')).toBe(false);
    expect(inPlugin('C:/work/OpenDraft/src/scripts/renderer/main.jsx')).toBe(false);
    expect(inPlugin('C:/work/OD-Sidekick/node_modules/react/index.js')).toBe(false);
  });

  it('matches POSIX directories and identifies shared runtime packages', () => {
    const inPlugin = pluginFileMatcher(['/work/OPENDRAFT-plugin/']);
    expect(inPlugin('/work/OPENDRAFT-plugin/src/register.js')).toBe(true);
    expect(inPlugin('/work/OPENDRAFT-plugin')).toBe(false);
    expect(inPlugin('/work/OPENDRAFT-pluginExtra/src/a.jsx')).toBe(false);
    expect(isSharedSingleton('react/jsx-runtime')).toBe(true);
    expect(isSharedSingleton('@tiptap/pm/state')).toBe(true);
    expect(isSharedSingleton('tesseract.js')).toBe(false);
  });

  it('loads no external modules when the configured entry list is empty', async () => {
    expect(buildTimePluginEntries('')).toEqual([]);
    const { metafile } = await build({
      entryPoints: [registry], bundle: true, write: false, metafile: true,
      plugins: [buildTimePlugins(coreSource, [])],
    });
    expect(Object.keys(metafile.inputs)).toEqual(['src/scripts/renderer/registeredPlugins.js']);
  });

  async function packageFixture(t, contents) {
    const dir = await mkdtemp(path.join(tmpdir(), 'opendraft-renderer-plugin-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    async function put(name, value) {
      const file = path.join(dir, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, value);
    }
    await put('package.json', '{"type":"module"}');
    await put('register.js', contents);
    const compile = () => build({
      entryPoints: [registry], bundle: true, write: false, metafile: true, logLevel: 'silent',
      plugins: [buildTimePlugins(coreSource, [path.join(dir, 'register.js')])],
    });
    return { put, compile };
  }

  it('shares application React and resolves the plugin’s own dependencies', async t => {
    const plugin = await packageFixture(t, `
      import { createElement } from 'react';
      import { uuid } from '@core/utils/uuid.js';
      import local from 'fixture-dependency';
      console.log(createElement('div', { id: uuid() }, local));
    `);
    await plugin.put('node_modules/react/index.js', 'exports.createElement = "plugin-specific-copy";');
    await plugin.put('node_modules/fixture-dependency/package.json', '{"type":"module"}');
    await plugin.put('node_modules/fixture-dependency/index.js', `
      import { createElement } from 'react';
      export default createElement('p', {}, 'local module');
    `);
    const { metafile } = await plugin.compile();
    const names = Object.keys(metafile.inputs).map(name => name.replace(/\\/g, '/'));
    expect(names).toContain('node_modules/react/index.js');
    expect(names).toContain('src/scripts/renderer/utils/uuid.js');
    expect(names.some(name => name.endsWith('/node_modules/fixture-dependency/index.js'))).toBe(true);
    expect(names.filter(name => name.endsWith('node_modules/react/index.js'))).toHaveLength(1);
  });

  it('reports unresolved packages while building', async t => {
    const plugin = await packageFixture(t, "import 'opendraft-nonexistent-test-package';");
    await expect(plugin.compile()).rejects.toThrow('Could not resolve "opendraft-nonexistent-test-package"');
  });
});
