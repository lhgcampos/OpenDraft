/**
 * The toolbar and the footer: which controls each bar shows, in what order,
 * on which side, how each one is labelled, and the presets a writer can start
 * from.
 *
 * Both bars are device chrome, not part of the script, so the layout lives in
 * the same local view state as the zoom. A writer who arranges the bars on a
 * laptop does not rearrange the iPad's.
 *
 * Started from the customisable toolbar in PR #217 (presets, named layouts,
 * plugin controls, overflow in the writer's order) and extended for
 * Discussion #273: a footer, start/end sides instead of pinned controls,
 * icon/text labels, a Layout switcher and a zoom slider.
 *
 * Panel buttons use the `panel:` prefix and a workspace panel id; plugin
 * controls use `plugin:` and the id they registered, so a saved layout
 * survives a plugin being turned off and back on.
 */


export const TOOLBAR_SIDES = ['start', 'center', 'end'];
/** How a control is labelled. `none` exists only for drop-downs that show their value. */


/**
 * Version of the saved layout. 2 added the status lines as footer items; a
 * layout saved before that gets them where the status bar always drew them.
 */
export const TOOLBAR_LAYOUT_VERSION = 2;


/** Prefix of an item a plugin registered in the toolbar slot. */
export const TOOLBAR_PLUGIN_PREFIX = 'plugin:';
/** Prefix of a button that opens one workspace panel. */
export const TOOLBAR_PANEL_PREFIX = 'panel:';

export const TOOLBAR_ITEMS = [
  { id: 'undo-redo', group: 'writing', kind: 'button', fixed: true },
  { id: 'element', group: 'writing', kind: 'select', defaultLabel: 'none', fixed: true },
  { id: 'font', group: 'writing', kind: 'select', defaultLabel: 'none', desktopOnly: true },
  { id: 'font-size', group: 'writing', kind: 'select', defaultLabel: 'none', desktopOnly: true },
  { id: 'format', group: 'writing', kind: 'button', desktopOnly: true },
  { id: 'align', group: 'writing', kind: 'button', desktopOnly: true },
  { id: 'search', group: 'writing', kind: 'button' },
  { id: 'notes', group: 'writing', kind: 'button' },
  { id: 'document', group: 'document', kind: 'button' },
  { id: 'title-page', group: 'document', kind: 'button' },
  { id: 'production', group: 'document', kind: 'button' },
  { id: 'views', group: 'view', kind: 'button' },
  { id: 'layout', group: 'view', kind: 'layout', defaultSide: 'end' },
  { id: 'theme', group: 'view', kind: 'button', defaultSide: 'end' },
  /**
   * Zoom: out/in buttons, a slider or both, with the level and Fit width. One
   * control, on whichever bar the writer puts it; it was two before (the
   * toolbar's buttons and #273's footer slider, LEGACY_FOOTER_ZOOM).
   */
  { id: 'zoom', group: 'view', kind: 'zoom', defaultLabel: 'icon', defaultSide: 'end' },
  { id: 'navigator', group: 'panels', kind: 'button' },
  // The status bar's lines, footer only. Their default sides are where the
  // status bar has always drawn them.
  { id: 'status-title', group: 'status', kind: 'status', footerOnly: true },
  { id: 'status-save', group: 'status', kind: 'status', footerOnly: true },
  { id: 'status-element', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'center' },
  { id: 'status-acts', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
  { id: 'status-runtime', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
  { id: 'status-words', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
  { id: 'status-revision', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
  { id: 'status-progress', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
  { id: 'status-page', group: 'status', kind: 'status', footerOnly: true, defaultSide: 'end' },
];

/** The status lines, in the order the status bar has always drawn them. */
export const STATUS_ITEM_IDS = TOOLBAR_ITEMS.filter((item) => item.kind === 'status').map((item) => item.id);

/** Whether a control is one of the status bar's lines. */
export function isStatusItem(id) {
  return ITEM_KIND_STATUS.has(id);
}
const ITEM_KIND_STATUS = new Set(STATUS_ITEM_IDS);

/** Whether a control may go on this bar. */
export function canPlaceOn(id, bar) {
  return bar === 'bottom' || !toolbarItemDefinition(id)?.footerOnly;
}

const ITEM_BY_ID = new Map(TOOLBAR_ITEMS.map((item) => [item.id, item]));

/** Panel ids a `panel:` button may name; kept in step with workspaceLayout. */
let knownPanelIds = new Set();
/** Called by workspaceLayout so the two modules do not import each other. */
export function registerToolbarPanelIds(ids) {
  knownPanelIds = new Set(ids);
}

/** The definition of a control, including panel and plugin controls. */
export function toolbarItemDefinition(id) {
  const known = ITEM_BY_ID.get(id);
  if (known) return known;
  if (id.startsWith(TOOLBAR_PANEL_PREFIX)) return { id, group: 'panels', kind: 'button' };
  if (id.startsWith(TOOLBAR_PLUGIN_PREFIX)) return { id, group: 'view', kind: 'button' };
  return undefined;
}

function isKnownItem(id) {
  if (ITEM_BY_ID.has(id)) return true;
  if (id.startsWith(TOOLBAR_PLUGIN_PREFIX)) return id.length > TOOLBAR_PLUGIN_PREFIX.length;
  if (id.startsWith(TOOLBAR_PANEL_PREFIX)) {
    const panel = id.slice(TOOLBAR_PANEL_PREFIX.length);
    // Before workspaceLayout registers its ids (tests, early boot) accept any.
    return panel.length > 0 && (knownPanelIds.size === 0 || knownPanelIds.has(panel));
  }
  return false;
}

/** The bars the app has always drawn, so upgrading changes nothing. */
const DEFAULT_TOP = ['undo-redo', 'element', 'font', 'font-size', 'format', 'align', 'search', 'notes'];
/** Zoom sits at the footer's end, where the status bar has had it since #273. */
const DEFAULT_BOTTOM = [...STATUS_ITEM_IDS, 'zoom'];

/** The footer's own zoom from #273, now the one `zoom` control. */
const LEGACY_FOOTER_ZOOM = 'status-zoom';

export const TOOLBAR_PRESETS = [
  { id: 'default', bars: { top: DEFAULT_TOP, bottom: DEFAULT_BOTTOM } },
  {
    id: 'writing',
    bars: { top: ['undo-redo', 'element', 'font', 'font-size', 'format', 'align', 'notes', 'theme'], bottom: DEFAULT_BOTTOM },
  },
  {
    id: 'review',
    bars: { top: ['undo-redo', 'navigator', 'document', 'search', 'views', 'notes', 'layout', 'theme'], bottom: DEFAULT_BOTTOM },
  },
  {
    id: 'everything',
    bars: {
      top: [
        'undo-redo', 'document', 'title-page', 'production', 'element', 'font', 'font-size', 'format', 'align',
        'search', 'views', 'notes', 'navigator', 'layout', 'theme',
      ],
      bottom: DEFAULT_BOTTOM,
    },
  },
];

export const DEFAULT_BAR_LABELS = { top: 'icon', bottom: 'text' };

export function defaultToolbarLayout() {
  return {
    version: TOOLBAR_LAYOUT_VERSION,
    bars: { top: [...DEFAULT_TOP], bottom: [...DEFAULT_BOTTOM] },
    options: {},
    labels: { ...DEFAULT_BAR_LABELS },
  };
}

export function findToolbarPreset(id) {
  return TOOLBAR_PRESETS.find((preset) => preset.id === id);
}

// ── Labels and sides ────────────────────────────────────────────────────

/** Only a drop-down that shows its value can do without a heading. */
export function canShowNoHeading(id, options) {
  const def = toolbarItemDefinition(id);
  if (!def) return false;
  if (def.kind === 'select') return true;
  return def.kind === 'layout' && (options?.layoutStyle ?? 'menu') === 'menu';
}

/** The label a control actually shows on a bar. A status line is always its text. */
export function effectiveLabel(id, bar, state) {
  if (isStatusItem(id)) return 'text';
  const options = state.options[id];
  const fallback = state.labels[bar] ?? DEFAULT_BAR_LABELS[bar];
  const chosen = options?.label ?? toolbarItemDefinition(id)?.defaultLabel ?? fallback;
  if (chosen === 'none' && !canShowNoHeading(id, options)) return fallback;
  return chosen;
}

/**
 * The zoom control's look on a bar: what the writer chose, or by default the
 * buttons on the toolbar and the slider with its buttons on the footer, as
 * each bar has always had it.
 */
export function effectiveZoomStyle(bar, options) {
  return options?.zoomStyle ?? (bar === 'bottom' ? 'both' : 'buttons');
}

export function effectiveSide(id, options) {
  return options[id]?.side ?? toolbarItemDefinition(id)?.defaultSide ?? 'start';
}

/** A bar's controls split by side, each in the writer's order. */
export function splitBySide(ids, options) {
  const sides = { start: [], center: [], end: [] };
  for (const id of ids) sides[effectiveSide(id, options)].push(id);
  return sides;
}

// ── Normalising saved values ────────────────────────────────────────────

/** The known items in a raw list, in order, without duplicates. */
function cleanItems(raw, seen) {
  if (!Array.isArray(raw)) return [];
  const items = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !isKnownItem(value) || seen.has(value)) continue;
    seen.add(value);
    items.push(value);
  }
  return items;
}

const LABELS = new Set(['icon', 'text', 'both', 'none']);
const BAR_LABELS = new Set(['icon', 'text', 'both']);
const SIDES = new Set(TOOLBAR_SIDES);
const ZOOM_STYLES = new Set(['buttons', 'slider', 'both']);
const LAYOUT_STYLES = new Set(['menu', 'buttons']);

function cleanOptions(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, value] of Object.entries(raw )) {
    if (!isKnownItem(id) || !value || typeof value !== 'object') continue;
    const v = value ;
    const o = {};
    if (typeof v.label === 'string' && LABELS.has(v.label)) o.label = v.label ;
    if (typeof v.side === 'string' && SIDES.has(v.side)) o.side = v.side ;
    if (typeof v.zoomStyle === 'string' && ZOOM_STYLES.has(v.zoomStyle)) o.zoomStyle = v.zoomStyle ;
    if (typeof v.layoutStyle === 'string' && LAYOUT_STYLES.has(v.layoutStyle)) o.layoutStyle = v.layoutStyle ;
    if (Array.isArray(v.hiddenLayouts)) o.hiddenLayouts = v.hiddenLayouts.filter((x) => typeof x === 'string');
    if (typeof v.editEntry === 'boolean') o.editEntry = v.editEntry;
    if (Object.keys(o).length > 0) out[id] = o;
  }
  return out;
}

function cleanLabels(raw) {
  const labels = { ...DEFAULT_BAR_LABELS };
  if (raw && typeof raw === 'object') {
    const v = raw ;
    if (typeof v.top === 'string' && BAR_LABELS.has(v.top)) labels.top = v.top ;
    if (typeof v.bottom === 'string' && BAR_LABELS.has(v.bottom)) labels.bottom = v.bottom ;
  }
  return labels;
}

/**
 * A saved layout, cleaned up.
 *
 * Unknown ids are dropped so a newer version's layout cannot ask for a control
 * this one does not have; a control can sit on one bar only; an empty or
 * malformed value falls back to the default layout. Plugin ids are kept
 * whether or not the plugin is installed right now: it may come back.
 *
 * `legacyItems` reads the single list PR #217's builds saved.
 */
export function normaliseToolbarLayout(raw, legacyItems) {
  const fallback = defaultToolbarLayout();
  const value = raw && typeof raw === 'object' ? raw  : null;
  const bars = value?.bars && typeof value.bars === 'object' ? value.bars  : null;
  const zoom = oneZoom(bars ? bars.top : legacyItems, bars?.bottom, value?.options);
  const seen = new Set();
  // Status lines cannot go on the toolbar; drop any a hand-edited value put there.
  const top = cleanItems(zoom.top, seen).filter((id) => canPlaceOn(id, 'top'));
  let bottom = cleanItems(zoom.bottom, seen);
  if (top.length === 0 && bottom.length === 0) return fallback;
  const options = cleanOptions(zoom.options);
  const version = typeof value?.version === 'number' ? value.version : 1;
  if (version < 2) bottom = withStatusLines(bottom, options);
  return { version: TOOLBAR_LAYOUT_VERSION, bars: { top, bottom }, options, labels: cleanLabels(value?.labels) };
}

/**
 * One zoom control. A layout from before they were merged may have the
 * toolbar's zoom and the footer's (#273) both; the footer's stays, where the
 * slider and Fit width were, and takes its settings with it. Nothing changes
 * for a layout that has only one of them, or neither.
 */
function oneZoom(rawTop, rawBottom, rawOptions) {
  try {
    const has = (list) => Array.isArray(list) && list.includes(LEGACY_FOOTER_ZOOM);
    if (!has(rawTop) && !has(rawBottom)) return { top: rawTop, bottom: rawBottom, options: rawOptions };
    const rename = (list) => (Array.isArray(list)
      ? list.filter((id) => id !== 'zoom').map((id) => (id === LEGACY_FOOTER_ZOOM ? 'zoom' : id))
      : list);
    let options = rawOptions;
    if (rawOptions && typeof rawOptions === 'object') {
      const { [LEGACY_FOOTER_ZOOM]: legacy, zoom: _replaced, ...rest } = rawOptions ;
      void _replaced;
      options = legacy ? { ...rest, zoom: legacy } : rest;
    }
    return { top: rename(rawTop), bottom: rename(rawBottom), options };
  } catch (err) {
    console.warn('[toolbar] could not merge the two zoom controls; keeping the layout as saved', err);
    return { top: rawTop, bottom: rawBottom, options: rawOptions };
  }
}

/**
 * A footer saved before the status lines were items: the lines go where the
 * status bar drew them, the writer's start-side controls before them (where
 * FooterControls drew them) and their end-side controls after.
 */
function withStatusLines(bottom, options) {
  const missing = STATUS_ITEM_IDS.filter((id) => !bottom.includes(id));
  const before = bottom.filter((id) => effectiveSide(id, options) === 'start');
  const after = bottom.filter((id) => effectiveSide(id, options) !== 'start');
  return [...before, ...missing, ...after];
}

/**
 * The writer's named layouts, cleaned up. An entry with no usable controls is
 * dropped rather than silently replaced by the default, which is not what
 * saving it meant.
 */
export function normaliseSavedToolbarLayouts(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const layouts = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry ;
    const id = typeof record.id === 'string' ? record.id : '';
    const label = typeof record.label === 'string' ? record.label.trim().slice(0, 40) : '';
    if (!id || !label || seen.has(id)) continue;
    // PR #217 saved `items`; this build saves `bars`.
    const layout = normaliseToolbarLayout(record.bars ? record : null, record.items);
    if (layout.bars.top.length === 0 && layout.bars.bottom.length === 0) continue;
    if (!record.bars && !Array.isArray(record.items)) continue;
    seen.add(id);
    layouts.push({ id, label, ...layout });
  }
  return layouts;
}

// ── Editing ─────────────────────────────────────────────────────────────

/** Where a control is, if it is on a bar. */
export function barOf(bars, id) {
  if (bars.top.includes(id)) return 'top';
  if (bars.bottom.includes(id)) return 'bottom';
  return null;
}

/**
 * Put a control on a bar, before `before` (or at the end of its side), taking
 * it off wherever it was. Placing it before another control moves it to that
 * control's side, so a drop lands where the writer let go.
 */
export function placeToolbarItem(
  state,
  id,
  bar,
  options = {},
) {
  if (!isKnownItem(id) || !canPlaceOn(id, bar)) return state;
  const { before = null } = options;
  let side = options.side;
  if (before && !side) side = effectiveSide(before, state.options);
  const nextOptions = { ...state.options };
  if (side && side !== effectiveSide(id, state.options)) nextOptions[id] = { ...nextOptions[id], side };
  const bars = {
    top: state.bars.top.filter((x) => x !== id),
    bottom: state.bars.bottom.filter((x) => x !== id),
  };
  const list = [...bars[bar]];
  let at = before ? list.indexOf(before) : -1;
  if (at < 0) {
    // The end of the item's side: after the last control on that side.
    const finalSide = side ?? effectiveSide(id, nextOptions);
    let last = -1;
    list.forEach((x, i) => { if (effectiveSide(x, nextOptions) === finalSide) last = i; });
    at = finalSide === 'start' && last < 0 ? 0 : last + 1;
    if (finalSide === 'end' && last < 0) at = list.length;
  }
  list.splice(at, 0, id);
  bars[bar] = list;
  return { ...state, bars, options: nextOptions };
}

/** Take a control off both bars. The toolbar keeps at least one control. */
export function removeToolbarItem(state, id) {
  if (state.bars.top.length === 1 && state.bars.top[0] === id) return state;
  return {
    ...state,
    bars: { top: state.bars.top.filter((x) => x !== id), bottom: state.bars.bottom.filter((x) => x !== id) },
  };
}

/** Swap a control with its neighbour on the same side, for the arrow buttons. */
export function shiftToolbarItem(state, id, delta) {
  const bar = barOf(state.bars, id);
  if (!bar) return state;
  const list = [...state.bars[bar]];
  const side = effectiveSide(id, state.options);
  const same = list.filter((x) => effectiveSide(x, state.options) === side);
  const index = same.indexOf(id);
  const target = same[index + delta];
  if (!target) return state;
  const a = list.indexOf(id);
  const b = list.indexOf(target);
  [list[a], list[b]] = [list[b], list[a]];
  return { ...state, bars: { ...state.bars, [bar]: list } };
}

export function setToolbarItemOptions(state, id, patch) {
  const merged = { ...state.options[id], ...patch };
  for (const key of Object.keys(merged) ) {
    if (merged[key] === undefined) delete merged[key];
  }
  return { ...state, options: { ...state.options, [id]: merged } };
}

/** Every control the palette can offer, built-in first. */
export function allToolbarItemIds(panelIds, pluginIds) {
  return [
    ...TOOLBAR_ITEMS.map((item) => item.id),
    ...panelIds.map((id) => `${TOOLBAR_PANEL_PREFIX}${id}`),
    ...pluginIds.map((id) => `${TOOLBAR_PLUGIN_PREFIX}${id}`),
  ];
}
