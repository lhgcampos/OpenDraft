import { i18next } from '../i18n/index.js';
import { usePluginDataStore } from '../stores/pluginDataStore.js';
import { toStorableEntry } from '../utils/pluginData.js';

/**
 * The words a plugin shows. A plugin that brought its own translations
 * (`addPluginResources`) names a key such as `my-plugin:export.label`; a plugin
 * without one — or a key with no entry — shows its plain English `label`.
 * Call it when rendering, never at import time, so it follows the language.
 */
export function resolvePluginText(key, fallback) {
  if (!key) return fallback;
  try {
    // exists() first: the app's missing-key handler would otherwise hand back the key itself.
    if (!i18next.isInitialized || !i18next.exists(key)) return fallback;
    const out = i18next.t(key, { defaultValue: fallback });
    return typeof out === 'string' && out ? out : fallback;
  } catch (err) {
    console.warn(`[plugins] could not translate "${key}"`, err);
    return fallback;
  }
}

// ── Plugin types ──


// ── Registry implementation ──

/** Legacy list of add-ons the writer turned on before defaults were configurable. */
export const ENABLED_ADDONS_KEY = 'opendraft:addons:enabled';
export const ADDON_PREFERENCE_PREFIX = 'opendraft:addons:preference:';

function readLegacyEnabledAddOns() {
  try {
    const raw = globalThis.localStorage?.getItem(ENABLED_ADDONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn('[add-ons] ignoring a malformed list of enabled add-ons');
      return new Set();
    }
    return new Set(parsed.filter((id) => typeof id === 'string'));
  } catch (err) {
    console.warn('[add-ons] could not read the legacy list of enabled add-ons', err);
    return new Set();
  }
}

function readAddOnPreference(id) {
  try {
    const value = globalThis.localStorage?.getItem(ADDON_PREFERENCE_PREFIX + id);
    if (value === 'true' || value === 'false') return value === 'true';
  } catch (err) {
    console.warn(`[add-ons] could not read the preference for ${id}`, err);
  }
}

function writeAddOnPreference(id, enabled) {
  try {
    globalThis.localStorage?.setItem(ADDON_PREFERENCE_PREFIX + id, String(enabled));
  } catch (err) {
    console.warn('[add-ons] could not remember the enabled add-ons; the choice lasts until the app closes', err);
  }
}

export class PluginRegistry {
   _plugins = new Map();
   _listeners = [];
   _revision = 0;
   _upgradeHandler = null;
   _grammarProviders = new Map();
   _grammarListeners = [];
   _enabledAddOns = new Set();
   _legacyEnabledAddOns = null;
  /**
   * Deployed (runtime) plugins, with the default the server gives each: the
   * admin's or the manifest's choice, or null when neither made one.
   */
   _runtimeAddOnDefaults = new Map();
  /** Add-ons whose default is on but which wait for the writer to turn them on. */
   _suggestedAddOns = new Set();
  /** Add-ons whose `onActivate` is still running; their `init` waits for it. */
   _activating = new Set();
  /** The editor open right now, as reported by the screenplay editor. */
   _editor = null;
  /** Plugins whose `init` has run (or is running). */
   _initialised = new Set();
  /** The context every `init` receives: `editor` reads the live editor. */
    _context;

  constructor() {
    const current = () => this._editor;
    this._context = {
      get editor() { return current(); },
    };
  }

  /** Plugins whose contributions reach the app. */
   _active() {
    return Array.from(this._plugins.values()).filter((p) => !p.optIn || this.isAddOnEnabled(p.id));
  }

   async _runActivate(plugin) {
    if (!plugin.onActivate) return;
    this._activating.add(plugin);
    try {
      await plugin.onActivate();
    } finally {
      this._activating.delete(plugin);
    }
  }

  /** Start an add-on that registered already turned on; roll it back if `onActivate` fails. */
   async _startAddOn(plugin) {
    this._enabledAddOns.add(plugin.id);
    try {
      await this._runActivate(plugin);
    } catch (err) {
      console.error(`[add-ons] ${plugin.id} could not start and has been left off`, err);
      if (this._plugins.get(plugin.id) === plugin && this._enabledAddOns.delete(plugin.id)) this._notify(plugin);
      return;
    }
    if (this._plugins.get(plugin.id) === plugin && this.isAddOnEnabled(plugin.id)) await this._initPending();
  }

  /** Call a plugin's `destroy`, containing anything it throws. */
   _destroy(plugin, why) {
    if (!plugin.destroy) return;
    try {
      plugin.destroy();
    } catch (err) {
      console.error(`[plugins] ${plugin.id} reported an error while being ${why}`, err);
    }
  }

  /**
   * The default for a deployed plugin, or undefined for one built into the
   * app. A deployed plugin that is not an add-on by itself was always on
   * before deployed plugins became add-ons, so with no admin or manifest
   * default it starts on; one that is opt-in by itself keeps its own default.
   */
   _runtimeDefault(plugin) {
    const value = this._runtimeAddOnDefaults.get(plugin.id);
    if (value === undefined) return undefined;
    if (value !== null) return value;
    return plugin.optIn ? undefined : true;
  }

  /**
   * Whether a default may turn this add-on on without the writer. Not when it
   * has settings the activation dialog asks for, nor when it declares what
   * leaves the device — unless it also says it `staysOnDevice`: the writer has
   * to see those and turn it on themselves.
   */
   _mayStartWithoutAsking(plugin) {
    if (!plugin || plugin.settings) return false;
    return plugin.staysOnDevice === true || (!plugin.privacy && !plugin.privacyKey);
  }

  /**
   * A plugin may register a callback for when the writer reaches a cloud
   * limit. Core calls it from QuotaExceededDialog when the user clicks "Upgrade".
   * If no handler is registered, core hides the Upgrade button.
   */
  registerUpgradeHandler(handler) {
    this._upgradeHandler = handler;
  }

  getUpgradeHandler() {
    return this._upgradeHandler;
  }

  /**
   * Called before loading deployed plugins, which are all managed as add-ons.
   * A null default means neither the admin nor the manifest chose one.
   */
  setRuntimeAddOnDefaults(defaults) {
    this._runtimeAddOnDefaults = defaults;
  }

  /** Register a plugin. Replaces any existing plugin with the same id. */
  register(plugin) {
    const replaced = this._plugins.get(plugin.id);
    if (replaced) this._destroy(replaced, 'replaced');
    const runtimeDefault = this._runtimeDefault(plugin);
    if (runtimeDefault !== undefined && !plugin.optIn) plugin = { ...plugin, optIn: true };
    this._plugins.set(plugin.id, plugin);
    // A replacement under the same id is a new plugin: its own init runs.
    this._initialised.delete(plugin.id);
    this._enabledAddOns.delete(plugin.id);
    if (plugin.optIn && this._startsEnabled(plugin.id, runtimeDefault ?? plugin.defaultEnabled ?? false)) {
      void this._startAddOn(plugin);
    }
    this._notify(plugin);
    void this._initPending();
  }

  // ── Add-ons ──

  /**
   * Whether a newly registered add-on starts on: the writer's saved choice,
   * else the default — but a default never turns on an add-on that has to ask
   * the writer first (see `_mayStartWithoutAsking`); that one is only suggested.
   */
   _startsEnabled(id, defaultEnabled) {
    this._suggestedAddOns.delete(id);
    const preference = readAddOnPreference(id);
    if (preference !== undefined) return preference;
    this._legacyEnabledAddOns ??= readLegacyEnabledAddOns();
    if (this._legacyEnabledAddOns.has(id)) return true;
    if (!defaultEnabled) return false;
    if (this._mayStartWithoutAsking(this._plugins.get(id))) return true;
    this._suggestedAddOns.add(id);
    return false;
  }

  /**
   * Whether an off add-on's default is on, but it waits for the writer because
   * it declares what leaves the device or has settings to ask for. Settings →
   * Add-ons can use this to recommend it; only the writer can turn it on.
   */
  isAddOnSuggested(id) {
    return this._suggestedAddOns.has(id) && !this.isAddOnEnabled(id);
  }

  /** Every add-on, on or off, sorted by name — for Settings → Add-ons. */
  getAddOns() {
    return Array.from(this._plugins.values())
      .filter((p) => p.optIn)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Whether the add-on is on. */
  isAddOnEnabled(id) {
    return this._enabledAddOns.has(id);
  }

  /** Whether a registered plugin's contributions reach the app right now. */
  isActive(id) {
    const plugin = this._plugins.get(id);
    return !!plugin && (!plugin.optIn || this.isAddOnEnabled(id));
  }

  /**
   * Turn an add-on on. The choice is remembered on this device. If the
   * add-on's `onActivate` throws, it is left off and the error is rethrown
   * for the caller to show.
   */
  async enableAddOn(id) {
    const plugin = this._plugins.get(id);
    if (!plugin) throw new Error(`No add-on called "${id}" is installed.`);
    if (!plugin.optIn) throw new Error(`"${plugin.name}" is part of the app and cannot be turned on or off.`);
    if (this.isAddOnEnabled(id)) return;
    this._enabledAddOns.add(id);
    try {
      await this._runActivate(plugin);
    } catch (err) {
      this._enabledAddOns.delete(id);
      console.error(`[add-ons] ${id} could not be turned on`, err);
      this._notify(plugin);
      throw new Error(`${plugin.name} could not be turned on: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (this._plugins.get(id) !== plugin || !this.isAddOnEnabled(id)) return;
    this._suggestedAddOns.delete(id);
    writeAddOnPreference(id, true);
    this._notify(plugin);
    await this._initPending();
  }

  /**
   * Turn an add-on off. Its contributions are withdrawn at once, even if its
   * own `onDeactivate` fails — an add-on the writer turned off never keeps
   * running.
   */
  async disableAddOn(id, ctx = { forgetSettings: false }) {
    const plugin = this._plugins.get(id);
    if (!this._enabledAddOns.delete(id)) return;
    this._suggestedAddOns.delete(id);
    writeAddOnPreference(id, false);
    this._notify(plugin);
    // Undo init, so what it set up stops; turning the add-on on again runs init again.
    if (plugin && this._initialised.delete(id)) this._destroy(plugin, 'turned off');
    if (!plugin?.onDeactivate) return;
    try {
      await plugin.onDeactivate(ctx);
    } catch (err) {
      console.error(`[add-ons] ${id} reported an error while turning off`, err);
      throw new Error(
        `${plugin.name} is off, but it could not finish cleaning up: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Unregister a plugin by id. Calls destroy() if defined. */
  unregister(id) {
    const plugin = this._plugins.get(id);
    if (plugin) this._destroy(plugin, 'removed');
    this._plugins.delete(id);
    this._enabledAddOns.delete(id);
    this._suggestedAddOns.delete(id);
    this._initialised.delete(id);
    this._notify(plugin);
  }

  /** Get all registered plugins. */
  getAll() {
    return Array.from(this._plugins.values());
  }

  /** Get menu items for a specific menu section, sorted by order. */
  getMenuItems(section) {
    const items = [];
    for (const plugin of this._active()) {
      if (plugin.menuItems) {
        items.push(...plugin.menuItems.filter((m) => m.section === section));
      }
    }
    return items.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }

  /** Get panels registered for a specific slot, sorted by order. */
  getPanels(slot) {
    const panels = [];
    for (const plugin of this._active()) {
      if (plugin.panels) {
        panels.push(...plugin.panels.filter((p) => p.slot === slot));
      }
    }
    return panels.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }

  /** Get plugin routes that ADD new paths (not overrides of built-ins). */
  getRoutes() {
    const routes = [];
    for (const plugin of this._active()) {
      if (plugin.routes) {
        routes.push(...plugin.routes.filter((r) => !r.override));
      }
    }
    return routes;
  }

  /** Look up an override for a built-in route path. Returns the
   *  registered component, or null if no plugin overrides this path.
   *  Last-registered wins on conflicts. */
  getRouteOverride(path) {
    let component = null;
    for (const plugin of this._active()) {
      if (!plugin.routes) continue;
      for (const r of plugin.routes) {
        if (r.override && r.path === path) component = r.component;
      }
    }
    return component;
  }

  /** Get all editor extensions from plugins. */
  getEditorExtensions() {
    const extensions = [];
    for (const plugin of this._active()) {
      if (plugin.editorExtensions) extensions.push(...plugin.editorExtensions);
    }
    return extensions;
  }

  /** Every plugin importer, in registration order. */
  getImporters() {
    const importers = [];
    for (const plugin of this._active()) {
      if (plugin.importers) importers.push(...plugin.importers);
    }
    return importers;
  }

  /** The importer that reads `ext` (no dot, any case), or null. First registered wins. */
  getImporterFor(ext) {
    const wanted = ext.toLowerCase();
    return this.getImporters().find((i) => i.extensions.some((e) => e.toLowerCase() === wanted)) ?? null;
  }

  /** Every plugin exporter, in registration order. */
  getExporters() {
    const exporters = [];
    for (const plugin of this._active()) {
      if (plugin.exporters) exporters.push(...plugin.exporters);
    }
    return exporters;
  }

  /** Every plugin report, in registration order. */
  getReports() {
    const reports = [];
    for (const plugin of this._active()) {
      if (plugin.reports) reports.push(...plugin.reports);
    }
    return reports;
  }

  /** Every plugin scene action, in registration order. */
  getSceneActions() {
    const actions = [];
    for (const plugin of this._active()) {
      if (plugin.sceneActions) actions.push(...plugin.sceneActions);
    }
    return actions;
  }

  // ── The open editor and plugin init ──

  /**
   * The screenplay editor calls this when its editor is ready, and with null
   * when it goes away. The first time there is an editor, every active
   * plugin's `init` runs.
   */
  setEditor(editor) {
    this._editor = editor;
    return this._initPending();
  }

  /** Forget `editor` if it is still the open one (an unmounting editor calls this). */
  releaseEditor(editor) {
    if (this._editor === editor) this._editor = null;
  }

  /** The editor open right now, or null. */
  getEditor() {
    return this._editor;
  }

  /** Run `init` for every active plugin with an editor at hand. Same as `setEditor(ctx.editor)`. */
  initAll(ctx) {
    return this.setEditor(ctx.editor);
  }

  /** Run `init` for active plugins that have not had it yet, once an editor exists. */
   async _initPending() {
    if (!this._editor) return;
    for (const plugin of this._active()) {
      if (!plugin.init || this._initialised.has(plugin.id)) continue;
      // An add-on still starting: its init runs once `onActivate` has succeeded.
      if (this._activating.has(plugin)) continue;
      // The script closed while an earlier init ran: the rest wait for the next one.
      if (!this._editor) return;
      this._initialised.add(plugin.id);
      try {
        await plugin.init(this._context);
      } catch (err) {
        console.error(`[plugins] ${plugin.id} could not start`, err);
      }
    }
  }

  /** Subscribe to registry changes (plugin added/removed). Returns unsubscribe. */
  subscribe = (listener) => {
    this._listeners.push(listener);
    return () => {
      this._listeners = this._listeners.filter((l) => l !== listener);
    };
  };

  getRevision = () => this._revision;

   _notify(changed) {
    this._revision += 1;
    for (const listener of this._listeners) listener();
    // A plugin with grammar providers coming or going (or such an add-on
    // turned on or off) changes the providers too: the editor rescans.
    if (changed?.grammarProviders && Object.keys(changed.grammarProviders).length > 0) {
      this._notifyGrammar();
    }
  }

  // ── Document data ──
  //
  // Each plugin can keep one JSON value inside the open script, under its own
  // id. It is saved and reopened with the script, carried through .odraft,
  // backups, FDX and Fountain, and synced to collaborators. Core keeps an
  // entry even while its plugin is off or not installed, so a script never
  // loses a plugin's data by being opened without it.

  /**
   * The value `pluginId` keeps in the open script, or undefined. Treat it as
   * read-only: change it through `setDocumentData`.
   */
  getDocumentData(pluginId) {
    return usePluginDataStore.getState().data[pluginId] ;
  }

  /**
   * Keep `value` in the open script under `pluginId` (undefined removes it).
   * The value is stored as a JSON copy and the script is marked for saving.
   * Throws, with a message fit to show, when the value is not JSON or is over
   * the size limit (2 MB serialized).
   */
  setDocumentData(pluginId, value) {
    if (!pluginId) throw new Error('setDocumentData needs the plugin id.');
    const entry = value === undefined ? undefined : toStorableEntry(pluginId, value);
    usePluginDataStore.getState().setEntry(pluginId, entry);
  }

  /**
   * Listen for any change to the open script's plugin data — a plugin's own
   * writes, a script opened or imported, a collaborator's edit. Returns
   * unsubscribe. Read the new value with `getDocumentData`.
   */
  subscribeDocumentData(listener) {
    return usePluginDataStore.subscribe((state, prev) => {
      if (state.data === prev.data) return;
      try {
        listener();
      } catch (err) {
        console.error('[plugins] a document-data listener failed', err);
      }
    });
  }

  // ── Grammar providers ──

  /** Register a grammar provider. Replaces any existing provider with the same name. */
  registerGrammarProvider(name, provider) {
    this._grammarProviders.set(name, provider);
    this._notifyGrammar();
  }

  /** Remove a grammar provider by name. */
  unregisterGrammarProvider(name) {
    this._grammarProviders.delete(name);
    this._notifyGrammar();
  }

  /** Get all registered grammar providers, in insertion order. */
  getGrammarProviders() {
    const providers = new Map(this._grammarProviders);
    for (const plugin of this._active()) {
      for (const [name, provider] of Object.entries(plugin.grammarProviders ?? {})) {
        // One registered by name directly wins, as it always has.
        if (!providers.has(name)) providers.set(name, provider);
      }
    }
    return Array.from(providers.entries()).map(([name, provider]) => ({ name, provider }));
  }

  /** Subscribe to grammar provider registry changes. Returns unsubscribe. */
  subscribeGrammar(listener) {
    this._grammarListeners.push(listener);
    return () => {
      this._grammarListeners = this._grammarListeners.filter((l) => l !== listener);
    };
  }

   _notifyGrammar() {
    for (const listener of this._grammarListeners) listener();
  }
}

export const pluginRegistry = new PluginRegistry();
