import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes.js';
import { useFormattingTemplateStore, applyDocumentTemplate } from '../stores/formattingTemplateStore.js';
import { resolveTemplateConflicts } from './templateConflicts.js';

import { insertActBreaks, scriptScenes } from './actStructure.js';

import { activeTimingOptions, computeSceneTiming } from './scriptTiming.js';


function captureFormat() {
  const s = useFormattingTemplateStore.getState();
  return {
    activeTemplateId: s.activeTemplateId,
    documentTemplate: s.documentTemplate,
    unreadableTemplateSnapshot: s.unreadableTemplateSnapshot,
  };
}

function sameFormatState(a, b) {
  return a.activeTemplateId === b.activeTemplateId
    && a.documentTemplate === b.documentTemplate
    && a.unreadableTemplateSnapshot === b.unreadableTemplateSnapshot;
}

/**
 * Is `current` still the script the change was made to? The editor is reused
 * when another script is opened, so the document alone can't say. Edits share
 * structure: typing rebuilds the block typed in and keeps the other top-level
 * nodes as the same objects. A script loaded in its place shares none of them.
 */
function sameScript(current, after) {
  if (current === after || after.childCount === 0) return true;
  const kept = new Set();
  after.forEach((node) => { kept.add(node); });
  let shared = false;
  current.forEach((node) => { if (kept.has(node)) shared = true; });
  return shared;
}

function restoreFormat(state) {
  useFormattingTemplateStore.setState({
    activeTemplateId: state.activeTemplateId,
    documentTemplate: state.documentTemplate,
    unreadableTemplateSnapshot: state.unreadableTemplateSnapshot,
  });
}

/** Make `template` the script's format, the way the format dialog always has. */
export function setFormat(template, isDocumentTemplate) {
  const store = useFormattingTemplateStore.getState();
  if (isDocumentTemplate) return applyDocumentTemplate(template);
  store.setActiveTemplateId(template.id === INDUSTRY_STANDARD_ID ? null : template.id);
  return true;
}

export function applyFormatChange(editor, request) {
  const previousFormat = captureFormat();
  const live = editor && !editor.isDestroyed ? editor : null;
  const docBefore = live ? live.state.doc : null;
  // The act plan's scene numbers were counted in the script as it stood.
  const planBasis = live && request.acts ? (live.state.doc.toJSON() ) : undefined;

  if (live && request.conflicts) {
    try {
      resolveTemplateConflicts(live, request.template, request.conflicts);
    } catch (err) {
      console.error('[formatChange] could not resolve template conflicts', err);
    }
  }

  if (!setFormat(request.template, request.isDocumentTemplate)) {
    // Nothing of the new format took; put back any conflict fixes as well.
    if (live && docBefore && !live.state.doc.eq(docBefore)) replaceDoc(live, docBefore);
    restoreFormat(previousFormat);
    return { ok: false, reason: 'invalidDocumentTemplate' };
  }

  let actsAdded = false;
  if (live && request.acts) {
    try {
      actsAdded = insertActBreaks(live, request.acts.plan, request.acts.outline, planBasis);
    } catch (err) {
      console.error('[formatChange] could not insert act breaks', err);
    }
  }

  const docAfter = live ? live.state.doc : null;
  const formatAfter = captureFormat();
  let used = false;
  const undo = () => {
    if (used) return 'unavailable';
    used = true;
    // The format store and the editor both outlive a script: undoing after
    // another script was opened (or the format changed again) would put the
    // old format on the wrong script, so it is refused.
    if (!sameFormatState(captureFormat(), formatAfter)) return 'stale';
    if (live && (live.isDestroyed || (docAfter && !sameScript(live.state.doc, docAfter)))) return 'stale';
    restoreFormat(previousFormat);
    if (!live || !docBefore || !docAfter || docAfter.eq(docBefore)) return 'full';
    // Only when the script is exactly as the change left it: undoing over the
    // writer's later typing would throw that typing away.
    if (!live.state.doc.eq(docAfter)) return 'formatOnly';
    replaceDoc(live, docBefore);
    return 'full';
  };
  return { ok: true, actsAdded, undo };
}

/**
 * The scenes an act may open on, with page estimates from the same measure
 * the runtime display uses — at one minute a page and no pacing, so seconds
 * read straight as pages.
 */
export function scenesForActs(json) {
  let pages;
  try {
    const timing = computeSceneTiming(json, { ...activeTimingOptions(), pageTimeSeconds: 60, pacingMultiplier: 1 });
    pages = timing.scenes.map((s) => s.autoEstimateSeconds / 60);
  } catch (err) {
    console.warn('[formatChange] could not estimate scene lengths; dividing by scene count', err);
  }
  return scriptScenes(json, pages);
}

/** Put a whole document back as one undoable step that collaborators receive. */
function replaceDoc(editor, doc) {
  try {
    const { state } = editor;
    const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
    editor.view.dispatch(tr);
  } catch (err) {
    console.error('[formatChange] could not restore the document', err);
  }
}
