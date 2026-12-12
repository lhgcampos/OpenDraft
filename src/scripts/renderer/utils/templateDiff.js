import { BUILT_IN_ELEMENT_IDS } from '../stores/formattingTypes.js';

/** The rule fields a reader can see on the page, in the order they are listed. */
export const VISIBLE_RULE_FIELDS = [
  'leftIndent', 'rightIndent', 'textAlign', 'marginTop', 'lineHeight',
  'textTransform', 'bold', 'italic', 'underline', 'strikethrough',
  'fontFamily', 'fontSize', 'numbering',
] ;


/** Element id of a block node, or null for structure that is not an element. */
function elementIdOf(node) {
  if (node.type === 'customElement') {
    const id = node.attrs?.customTypeId;
    return typeof id === 'string' && id ? id : null;
  }
  return node.type && BUILT_IN_ELEMENT_IDS.includes(node.type) ? node.type : null;
}

/**
 * How many of each element the document contains, at any depth — dual
 * dialogue columns and AV cells hold elements too.
 */
export function countElements(doc) {
  const counts = new Map();
  const walk = (node) => {
    const id = elementIdOf(node);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const child of node.content ?? []) {
      if (child && typeof child === 'object' && child.type !== 'text') walk(child);
    }
  };
  if (doc) walk(doc);
  return counts;
}

function fieldValue(template, rule, field) {
  if (field === 'lineHeight') return template.lineHeightMultiplier?.[rule.id] ?? 1;
  // Running numbers beside the element (a podcast's numbered lines): shown or not.
  if (field === 'numbering') return !!rule.numbering?.enabled;
  const value = rule[field];
  return value === undefined ? null : value;
}

function sameValue(a, b) {
  // Indents and spacing are stored as floats; 1.5 and 1.50000001 are the same line.
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.005;
  return a === b;
}

function labelFor(id, to, from) {
  return to.rules[id]?.label || from.rules[id]?.label || id;
}

/**
 * Compare two formats as they would apply to `doc`.
 *
 * Elements the target disables or lacks are not listed: those are conflicts,
 * which `detectTemplateConflicts` reports with a choice of replacement.
 */
export function diffTemplates(
  from,
  to,
  doc,
  options = {},
) {
  const counts = countElements(doc);
  const elements = [];

  for (const [id, count] of counts) {
    const before = from.rules[id];
    const after = to.rules[id];
    if (!before || !after || !after.enabled) continue;
    const changes = [];
    for (const field of VISIBLE_RULE_FIELDS) {
      if (field === 'marginTop' && id === 'sceneHeading' && options.sceneHeadingSpacePinned) continue;
      const a = fieldValue(from, before, field);
      const b = fieldValue(to, after, field);
      if (!sameValue(a, b)) changes.push({ field, from: a, to: b });
    }
    if (changes.length) elements.push({ id, label: after.label || id, count, changes });
  }
  // Script order is not known here; the format's own rule order is the next
  // best thing, and keeps Scene Heading, Action, Character… in the usual order.
  const order = Object.keys(to.rules);
  elements.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  const pageTimeFrom = from.pageTimeSeconds ?? 60;
  const pageTimeTo = to.pageTimeSeconds ?? 60;
  const lineSpacingFrom = from.lineSpacing ?? 1;
  const lineSpacingTo = to.lineSpacing ?? 1;

  const breaksFrom = new Set(from.forceBreakBefore ?? []);
  const breaksTo = new Set(to.forceBreakBefore ?? []);
  const asCount = (id) => ({ id, label: labelFor(id, to, from), count: counts.get(id) ?? 0 });
  const added = [...breaksTo].filter((id) => !breaksFrom.has(id)).map(asCount);
  const removed = [...breaksFrom].filter((id) => !breaksTo.has(id)).map(asCount);

  const diff = {
    elements,
    pageTime: pageTimeFrom !== pageTimeTo ? { from: pageTimeFrom, to: pageTimeTo } : null,
    lineSpacing: Math.abs(lineSpacingFrom - lineSpacingTo) > 0.001 ? { from: lineSpacingFrom, to: lineSpacingTo } : null,
    forcedBreaks: { added, removed },
    mode: from.mode !== to.mode ? { from: from.mode, to: to.mode } : null,
    noVisibleChange: false,
  };
  // Page time and mode do not show on the page; a page break only shows if
  // the script has the element it breaks before.
  diff.noVisibleChange = elements.length === 0
    && diff.lineSpacing === null
    && !added.some((b) => b.count > 0)
    && !removed.some((b) => b.count > 0);
  return diff;
}
