import { jsonBlockText } from './nodeText.js';
import { getTextLines } from './wrapText.js';
import { isNonPrintingType } from './nonPrinting.js';
import { dualColumnsOf, dualDialogueLineCount } from './dualDialogue.js';
import { DEFAULT_SPACE_BEFORE, resolveSceneHeadingSpaceBefore, withSceneHeadingSpace } from './elementSpacing.js';
import { CHARS_PER_LINE, activeTemplateHints, buildTemplateHints, getPageMetrics } from '../editor/pagination.js';
import { DEFAULT_PAGE_LAYOUT, useEditorStore, } from '../stores/editorStore.js';
import { templateForSavedContent, useFormattingTemplateStore } from '../stores/formattingTemplateStore.js';
import { PACING_OPTIONS, normalizeScriptProfile, pacingMultiplier } from './scriptProfile.js';

// ── Constants ────────────────────────────────────────────────────────

/** One printed page ≈ one minute of screen time — the screenplay standard. */
export const DEFAULT_PAGE_TIME_SECONDS = 60;

/** Elements that make up a dialogue block, for the per-scene breakdown. */
const DIALOGUE_TYPES = new Set(['character', 'dialogue', 'parenthetical', 'lyrics', 'dualDialogue']);

// ── Types ────────────────────────────────────────────────────────────


/** Letter/A4 with the default template — what a headless caller gets. */
export const DEFAULT_TIMING_OPTIONS = {
  linesPerPage: getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage,
  spaceBefore: DEFAULT_SPACE_BEFORE,
  lineHeightMultiplier: {},
  pageTimeSeconds: DEFAULT_PAGE_TIME_SECONDS,
  pacingMultiplier: 1,
};

/**
 * Timing options for the open document: its page layout and the active
 * template's spacing and page time. Falls back to the defaults piecewise when
 * a store has not hydrated (tests, headless export).
 */
export function activeTimingOptions(layout) {
  const opts = { ...DEFAULT_TIMING_OPTIONS };
  try {
    const state = useEditorStore.getState();
    const pageLayout = layout ?? state.pageLayout;
    if (pageLayout) opts.linesPerPage = getPageMetrics(pageLayout).linesPerPage;
    opts.pacingMultiplier = pacingMultiplier(state.scriptProfile?.pacing);
  } catch (err) {
    console.warn('[scriptTiming] could not read page layout, using defaults', err);
  }
  try {
    const hints = activeTemplateHints();
    opts.spaceBefore = hints.spaceBefore;
    opts.lineHeightMultiplier = hints.lineHeightMultiplier;
    const pts = useFormattingTemplateStore.getState().getActiveTemplate()?.pageTimeSeconds;
    if (typeof pts === 'number' && pts > 0) opts.pageTimeSeconds = pts;
  } catch (err) {
    console.warn('[scriptTiming] could not read template, using defaults', err);
  }
  if (!(opts.linesPerPage > 0)) opts.linesPerPage = DEFAULT_TIMING_OPTIONS.linesPerPage;
  if (!(opts.pacingMultiplier > 0)) opts.pacingMultiplier = 1;
  return opts;
}

/**
 * Timing for a saved script the editor does not have open — one episode of a
 * project — by its own page layout, format and pacing, as the editor would
 * time it once opened.
 */
export function savedTimingOptions(content) {
  let saved = content._pageLayout;
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved); } catch { saved = null; }
  }
  const layout = { ...DEFAULT_PAGE_LAYOUT, ...(saved && typeof saved === 'object' ? saved  : {}) };
  const template = templateForSavedContent(content);
  const hints = buildTemplateHints(template);
  const opts = {
    ...DEFAULT_TIMING_OPTIONS,
    linesPerPage: getPageMetrics(layout).linesPerPage,
    pacingMultiplier: pacingMultiplier(normalizeScriptProfile(content._scriptProfile).pacing),
  };
  if (template) {
    opts.spaceBefore = hints.spaceBefore;
    opts.lineHeightMultiplier = hints.lineHeightMultiplier;
    if (typeof template.pageTimeSeconds === 'number' && template.pageTimeSeconds > 0) opts.pageTimeSeconds = template.pageTimeSeconds;
  }
  opts.spaceBefore = withSceneHeadingSpace(opts.spaceBefore, resolveSceneHeadingSpaceBefore(content));
  if (!(opts.linesPerPage > 0)) opts.linesPerPage = DEFAULT_TIMING_OPTIONS.linesPerPage;
  if (!(opts.pacingMultiplier > 0)) opts.pacingMultiplier = 1;
  return opts;
}

// ── Helpers ──────────────────────────────────────────────────────────

/** Element id of a top-level JSON node — a custom element's own id. */
function elementIdOf(node) {
  if (node.type === 'customElement' && typeof node.attrs?.customTypeId === 'string') {
    return node.attrs.customTypeId;
  }
  return node.type || '';
}

/**
 * Printed lines an element occupies, excluding the space above it — measured
 * exactly as editor pagination measures it, so a scene's time and its length
 * in pages tell the same story. Hard breaks count as line breaks.
 */
function elementLines(node, opts) {
  const type = node.type || '';
  if (type === 'screenplayImage') return Math.max(1, Number(node.attrs?.heightLines) || 8);
  if (type === 'dualDialogue') return dualDialogueLineCount(dualColumnsOf(node, (c) => jsonBlockText(c )));
  const lines = getTextLines(jsonBlockText(node), CHARS_PER_LINE[type] || 62);
  return lines * (opts.lineHeightMultiplier[elementIdOf(node)] ?? 1);
}

// ── Main computation ─────────────────────────────────────────────────


function measureScriptLines(doc, opts) {
  const scenes = [];
  // Whatever plays before the first scene heading — a cold open's action, a
  // FADE IN: — is screen time too, though it belongs to no scene.
  let preambleLines = 0;
  let current = null;
  let isFirst = true;

  for (const node of doc.content ?? []) {
    const type = node.type || '';
    // Neither the title page nor a Section/Note is ever on a script page.
    if (type === 'titlePage' || isNonPrintingType(type)) continue;
    // An empty paragraph is the caret's resting place, not script — a new
    // document is one, and must read as no runtime at all rather than "0m".
    if (type !== 'screenplayImage' && type !== 'dualDialogue' && !jsonBlockText(node).trim()) continue;

    const space = isFirst ? 0 : (opts.spaceBefore[elementIdOf(node)] ?? 0);
    const lines = space + elementLines(node, opts);
    isFirst = false;

    if (type === 'sceneHeading') {
      current = {
        heading: jsonBlockText(node),
        dialogueLines: 0,
        actionLines: 0,
        // The heading's own lines and the gap above it are scene time.
        otherLines: lines,
        overrideSeconds: node.attrs?.timingOverride != null ? Number(node.attrs.timingOverride) : null,
      };
      scenes.push(current);
    } else if (!current) {
      preambleLines += lines;
    } else if (DIALOGUE_TYPES.has(type)) {
      current.dialogueLines += lines;
    } else if (type === 'action') {
      current.actionLines += lines;
    } else {
      current.otherLines += lines;
    }
  }

  return { scenes, preambleLines };
}

function timeMeasuredScenes(measured, opts) {
  const secondsPerLine = (opts.pageTimeSeconds / opts.linesPerPage) * (opts.pacingMultiplier || 1);
  const scenes = [];
  const preambleSeconds = Math.round(measured.preambleLines * secondsPerLine);
  let cumulative = preambleSeconds;
  for (const current of measured.scenes) {
    const scene = timeScene(current, secondsPerLine, scenes.length);
    cumulative += scene.finalSeconds;
    scene.cumulativeSeconds = cumulative;
    scenes.push(scene);
  }
  return { scenes, preambleSeconds, totalSeconds: cumulative };
}

export function computeSceneTiming(doc, opts = activeTimingOptions()) {
  return timeMeasuredScenes(measureScriptLines(doc, opts), opts);
}

/** Measure the printed lines once for all three runtime previews. */
export function pacingPreviewSeconds(doc, opts = activeTimingOptions()) {
  const measured = measureScriptLines(doc, opts);
  return PACING_OPTIONS.map(({ id, multiplier }) => ({
    id, seconds: timeMeasuredScenes(measured, { ...opts, pacingMultiplier: multiplier }).totalSeconds,
  }));
}

function timeScene(current, secondsPerLine, sceneIndex) {
  const dialogueSeconds = current.dialogueLines * secondsPerLine;
  const actionSeconds = current.actionLines * secondsPerLine;
  const otherSeconds = current.otherLines * secondsPerLine;
  const autoEstimateSeconds = Math.round(dialogueSeconds + actionSeconds + otherSeconds);
  const override = current.overrideSeconds != null && Number.isFinite(current.overrideSeconds)
    ? current.overrideSeconds
    : null;

  return {
    sceneIndex,
    heading: current.heading,
    autoEstimateSeconds,
    overrideSeconds: override,
    finalSeconds: override ?? autoEstimateSeconds,
    cumulativeSeconds: 0, // filled in after
    breakdown: {
      dialogueSeconds: Math.round(dialogueSeconds),
      actionSeconds: Math.round(actionSeconds),
      otherSeconds: Math.round(otherSeconds),
    },
  };
}

// ── Formatting ───────────────────────────────────────────────────────

/** Format seconds as "1h 47m" or "2:15" (mm:ss for short durations) */
export function formatRuntime(seconds) {
  // To the second: whole minutes hide most of what an edit changes, and a
  // short script would otherwise read as "0m" with something on the page.
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Format seconds as "M:SS" for per-scene display */
export function formatSceneDuration(seconds) {
  // Round once, up front, so 119.6s reads "2:00" and never "1:60".
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Get color for scene duration (for SceneNavigator timing column) */
export function getTimingColor(seconds) {
  if (seconds < 60) return '#94a3b8';   // grey — very short
  if (seconds < 180) return '#10b981';  // green — normal
  if (seconds < 300) return '#f59e0b';  // yellow — long
  return '#ef4444';                     // red — very long
}
