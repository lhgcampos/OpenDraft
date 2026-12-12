import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
/**
 * Every core add-on goes through the plugin architecture: it is an opt-in
 * plugin registered from addons/index.ts, and no other part of the app reaches
 * into an add-on directly — an add-on wired straight into the editor, toolbar
 * or menus could not be turned off.
 */
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import i18next from 'i18next';
import { CORE_ADDONS, addOnProblem, registerCoreAddOns, whenTranslationsReady } from "./index.js";
import { pluginRegistry, } from "../plugins/registry.js";

const SRC = join(import.meta.dirname, '..');

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('core add-ons', () => {
  it('are all opt-in, described, and say what leaves the device', () => {
    for (const plugin of CORE_ADDONS) {
      expect(addOnProblem(plugin)).toBeNull();
    }
  });

  it('are only reached through the plugin registry', () => {
    const offenders = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file).split(sep).join('/');
      if (rel.startsWith('addons/') || rel === 'App.tsx') continue;
      const text = readFileSync(file, 'utf8');
      if (/from\s+['"][^'"]*\/addons(\/|['"])|import\s+['"][^'"]*\/addons(\/|['"])/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it('refuse to register a plugin that is not opt-in', () => {
    const error = spies.spyOn(console, 'error').mockImplementation(() => {});
    const alwaysOn = {
      id: 'always-on-assistant', name: 'Assistant', version: '1.0.0',
      description: 'Chat.', privacy: 'Sends text to a server.',
    };
    registerCoreAddOns([alwaysOn]);
    expect(pluginRegistry.getAll().some((p) => p.id === 'always-on-assistant')).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('not marked optIn'));
    error.mockRestore();
  });

  it('are registered, not refused, when the app imports them before i18n starts', async () => {
    // main.tsx imports App (and so this module) before it awaits initI18n().
    // The shared test setup has already started the global i18next, so use a
    // fresh instance to stand in for the app at import time.
    const i18n = i18next.createInstance();
    // The app's typed keys don't cover this test-only namespace.
    const translated = (key) => (i18n.t )(key);
    const plugin = {
      id: 'translated-add-on', name: 'Translated', version: '1.0.0', optIn: true,
      get description() { return translated('demo:description'); },
      get privacy() { return translated('demo:privacy'); },
    };
    const error = spies.spyOn(console, 'error').mockImplementation(() => {});
    const register = spies.fn(() => registerCoreAddOns([plugin]));

    // What registering on import did: the description reads empty.
    expect(addOnProblem(plugin)).toContain('no description');

    whenTranslationsReady(i18n, register);
    expect(register).not.toHaveBeenCalled();

    await i18n.init({
      lng: 'en', ns: ['demo'],
      resources: { en: { demo: { description: 'Does a thing.', privacy: 'Nothing leaves the device.' } } },
    });
    expect(register).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(pluginRegistry.getAll().some((p) => p.id === 'translated-add-on')).toBe(true);

    whenTranslationsReady(i18n, register);
    expect(register).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });
});
