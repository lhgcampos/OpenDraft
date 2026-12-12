import { AV_BLOCK_RULE_ID, isTitlePageRuleId } from '../stores/formattingTypes.js';
import { useFormattingTemplateStore, templateForSavedContent } from '../stores/formattingTemplateStore.js';
import { elementIdOf } from './pageBreaks.js';
import { retainElementNumbers, storedElementNumber, numberingGroups } from './lockedElementNumbers.js';
import { NON_PRINTING_TYPES } from './nonPrinting.js';

/** The attribute a numbered node carries in the copy the exporters are given. */
export const ELEMENT_NUMBER_ATTR = 'elementNumber';

/**
 * The AV body's own paragraph types (editor/extensions/AvBlock
 * `AV_BASE_CELL_ELEMENT_IDS`, not imported so the exporters need not load the
 * editor). They exist only inside AV cells, which number their own shots.
 */
const AV_CELL_ONLY = new Set(['avPara', 'avShot', 'avDirection', 'avGraphic']);

/** Elements whose own numbering lives elsewhere, or that never reach the page. */
const NEVER_NUMBERED = new Set(['sceneHeading', AV_BLOCK_RULE_ID, ...AV_CELL_ONLY, ...NON_PRINTING_TYPES]);

/** Can a format number this element? */
export function isNumberableElementId(id) {
  return !NEVER_NUMBERED.has(id) && !isTitlePageRuleId(id);
}

/** Can this element restart another element's count? */
export function isResetElementId(id) {
  return id !== AV_BLOCK_RULE_ID && id !== 'note' && !AV_CELL_ONLY.has(id) && !isTitlePageRuleId(id);
}

/** The elements of a template a writer may number, in the template's own order. */
export function numberableElementIds(rules) {
  return Object.keys(rules).filter((id) => rules[id].enabled && isNumberableElementId(id));
}

/** The elements of a template that may restart a count, in the template's own order. */
export function resetElementIds(rules) {
  return Object.keys(rules).filter((id) => rules[id].enabled && isResetElementId(id));
}

/** Numbering settings keyed by element id, only for elements that are numbered. */


/** The numbered elements of a set of template rules. Empty when there are none. */
export function numberingRulesOf(rules) {
  const out = {};
  if (!rules) return out;
  for (const [id, rule] of Object.entries(rules)) {
    if (rule?.enabled && rule.numbering?.enabled && isNumberableElementId(id)) out[id] = rule.numbering;
  }
  return out;
}

/**
 * The numbered elements of the active template.
 *
 * Read defensively, as `getForceBreakIds` is: an export must still come out
 * when the template store has not been hydrated (tests, headless export), and
 * a script with nothing numbered is the answer that changes nothing.
 */
export function getElementNumberingRules() {
  try {
    return numberingRulesOf(useFormattingTemplateStore.getState().getActiveTemplate().rules);
  } catch (err) {
    console.warn('[elementNumbers] could not read template numbering rules', err);
    return {};
  }
}

/**
 * The numbered elements of a saved script's own format — for exporting a
 * script that is not the one open in the editor, whose format the active one
 * may not be. A format this device does not have numbers nothing.
 */
export function numberingRulesForSaved(content) {
  try {
    return numberingRulesOf(templateForSavedContent(content)?.rules);
  } catch (err) {
    console.warn('[elementNumbers] could not read the saved script\'s numbering rules', err);
    return {};
  }
}

/**
 * A saved script's body, labelled with its own format's element numbers as
 * its own settings show them. Exporters print the labels they find, so this is
 * all a caller exporting saved content needs.
 */
export function labelSavedContent(doc, content) {
  return withElementNumbers(doc, {
    visible: content?._elementNumbersVisible !== false,
    sceneNumbersVisible: content?._sceneNumbersVisible !== false,
    rules: numberingRulesForSaved(content),
  });
}

export function hasNumbering(rules) {
  return Object.keys(rules).length > 0;
}

/** One element of the script, as far as numbering is concerned. */


/** Is this element's number the start of its own line rather than a margin note? */
export function isInlineNumbering(numbering) {
  return numbering?.placement === 'inline';
}

const ONES = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
  'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

/**
 * A count spelled out in capitals, the way a comic script heads its pages:
 * ONE, TWENTY-TWO, ONE HUNDRED FOUR. Digits from 1000 on — no script has that
 * many pages, and a number nobody can read at a glance helps no one.
 */
export function numberInWords(n) {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} HUNDRED${rest ? ` ${numberInWords(rest)}` : ''}`;
}

/**
 * The label each element should carry, in document order — null where it
 * carries none.
 */
function assignAutomaticElementNumbers(
  items,
  rules,
  opts,
) {
  const out = new Array(items.length).fill(null);
  const ids = Object.keys(rules);
  if (ids.length === 0) return out;

  /** The element whose count this one advances — itself, unless it counts with
   *  another numbered element that keeps a count of its own (one level only, so
   *  a chain or a loop of `countWith` cannot leave an element without one). */
  const counterOf = (id) => {
    const w = rules[id].countWith;
    return w && w !== id && rules[w] && !rules[w].countWith ? w : id;
  };
  const counters = ids.filter((id) => counterOf(id) === id);
  const startOf = (id) => {
    const s = rules[id].startAt;
    return typeof s === 'number' && Number.isFinite(s) ? Math.max(0, Math.floor(s)) : 1;
  };
  /** The number the next one of each count gets. */
  const next = new Map(counters.map((id) => [id, startOf(id)]));
  /** For each element that restarts counts, the counts it restarts. */
  const resetBy = new Map();
  for (const id of counters) {
    for (const trigger of rules[id].resetOn ?? []) {
      // An element restarting its own count would number every one of them 1.
      if (trigger === id) continue;
      resetBy.set(trigger, [...(resetBy.get(trigger) ?? []), id]);
    }
  }

  // Manual anchors and older imports must not collide with automatic labels.
  // Reserve them in the same counter/reset scopes as the locked resolver.
  const reserved = new Map();
  if (items.some((item) => item.number && !item.numberAutomatic)) {
    for (const group of numberingGroups(items, rules)) {
      const labels = new Set(group
        .filter((i) => items[i].number && !items[i].numberAutomatic)
        .map((i) => items[i].number.toUpperCase()));
      for (const i of group) reserved.set(i, labels);
    }
  }
  let scene = null;
  items.forEach((item, i) => {
    if (item.elementId === 'sceneHeading') {
      const n = item.sceneNumber == null ? '' : String(item.sceneNumber).trim();
      scene = opts.sceneNumbersVisible && n ? n : null;
    }
    for (const id of resetBy.get(item.elementId) ?? []) next.set(id, startOf(id));

    const rule = rules[item.elementId];
    // An empty line waits for its text before taking a number — except a
    // heading whose number IS its text, which is numbered from the moment it
    // is made.
    if (!rule || (item.empty && !isInlineNumbering(rule))) return;
    const counter = counterOf(item.elementId);
    let n = next.get(counter) ?? startOf(counter);
    const label = (value) => {
      const num = rule.style === 'scene' && scene
        ? `${scene}.${value}`
        : rule.style === 'words' ? numberInWords(value) : String(value);
      return `${rule.prefix ?? ''}${num}`;
    };
    if (!item.number || item.numberAutomatic) {
      while (reserved.get(i)?.has(label(n).toUpperCase())) n++;
    }
    next.set(counter, n + 1);
    out[i] = label(n);
  });
  return out;
}

/** Explicit labels are anchors; unlocked unlabelled scripts retain their old output. */
export function assignElementNumbers(items, rules, opts) {
  const automatic = assignAutomaticElementNumbers(items, rules, opts);
  return retainElementNumbers(items, rules, automatic);
}

// ── Walking a document ───────────────────────────────────────────────────

/** Containers whose children are numbered in reading order: left column, then right. */
const DESCEND = new Set(['dualDialogue', 'dualDialogueColumn']);

/** Plain text of a JSON node, enough to know whether it is empty. */
function jsonHasText(node) {
  if (typeof node.text === 'string' && node.text.trim() !== '') return true;
  return (node.content ?? []).some(jsonHasText);
}

/** The numbered elements of a JSON document, in reading order, with the node each came from. */
export function collectJSON(doc) {
  const out = [];
  const walk = (nodes) => {
    for (const node of nodes ?? []) {
      if (!node || typeof node !== 'object') continue;
      const type = node.type || 'general';
      if (DESCEND.has(type)) { walk(node.content); continue; }
      // An AV body numbers its own shots (AvCueDecorations); nothing inside it is ours.
      if (type === AV_BLOCK_RULE_ID) continue;
      out.push({
        node,
        item: {
          elementId: elementIdOf({ type, attrs: node.attrs }),
          empty: !jsonHasText(node),
          number: isNumberableElementId(elementIdOf({type,attrs:node.attrs}))
            ? storedElementNumber(node.attrs?.elementNumber) : null,
          numberLocked: node.attrs?.elementNumberLocked === true,
          numberAutomatic: node.attrs?.elementNumberAutomatic === true,
          sceneNumber: type === 'sceneHeading' ? (node.attrs?.sceneNumber ) ?? null : undefined,
        },
      });
    }
  };
  walk(doc?.content);
  return out;
}

/**
 * A node with `label` written in front of its text, as an inline-numbered
 * heading prints: PANEL 3, or PAGE ONE (SPLASH) when the writer added to it.
 */
function withLeadingLabel(node, label) {
  if (node.attrs?.elementNumber) node = { ...node, attrs: { ...node.attrs, elementNumber: null } };
  const [first, ...rest] = node.content ?? [];
  const text = jsonHasText(node) ? `${label} ` : label;
  // Joined to plain text that follows it, so Word and Final Draft get one run
  // rather than two; kept apart from styled text, whose marks are not its own.
  if (first?.type === 'text' && typeof first.text === 'string' && !first.marks?.length) {
    return { ...node, content: [{ ...first, text: text + first.text }, ...rest] };
  }
  return { ...node, content: [{ type: 'text', text }, ...(first ? [first, ...rest] : [])] };
}

/**
 * A copy of `doc` whose numbered elements carry their label in
 * `attrs.elementNumber`, for an exporter to print.
 *
 * `inlineAsText` is for the outputs that only ever leave the app — PDF, Word,
 * an exported Final Draft file: an inline-numbered element (PANEL 3) gets its
 * label as the start of its text, so it prints as the line it is on screen.
 * Without it the label goes in the attribute like any other, which is what a
 * linked file wants: one read back must not come home with "PANEL 3" typed
 * into a panel the template numbers again.
 *
 * Returns `doc` itself — not a copy — when nothing is numbered or numbers are
 * hidden and no stored references need suppressing. Stored references are
 * cleared only in the export copy; native saves retain the original attributes.
 */
export function withElementNumbers(
  doc,
  opts,
) {
  if (!doc?.content) return doc;
  if (!opts.visible) {
    if (!collectJSON(doc).some((f) => f.item.number)) return doc;
    const hide = (node) => {
      if (DESCEND.has(node.type ?? '') && node.content)
        return { ...node, content: node.content.map(hide) };
      return node.attrs?.elementNumber
        ? { ...node, attrs: { ...node.attrs, elementNumber: null } }
        : node;
    };
    return { ...doc, content: doc.content.map(hide) };
  }
  const rules = opts.rules ?? getElementNumberingRules();
  const found = collectJSON(doc);
  const labels = assignElementNumbers(found.map((f) => f.item), rules, opts);
  const byNode = new Map();
  found.forEach((f, i) => {
    const label = labels[i];
    if (label == null) {
      // An empty imported paragraph waits for text before joining its counter.
      if (f.item.number && f.item.numberAutomatic && rules[f.item.elementId]) {
        byNode.set(f.node, { label: null, inline: false });
      }
      return;
    }
    byNode.set(f.node, { label, inline: opts.inlineAsText === true && isInlineNumbering(rules[f.item.elementId]) });
  });
  if (byNode.size === 0) return doc;

  const copy = (node) => {
    const hit = byNode.get(node);
    if (hit?.inline && hit.label != null) return withLeadingLabel(node, hit.label);
    if (hit) return { ...node, attrs: { ...(node.attrs ?? {}), [ELEMENT_NUMBER_ATTR]: hit.label } };
    const type = node.type || 'general';
    if (DESCEND.has(type) && node.content) return { ...node, content: node.content.map(copy) };
    return node;
  };
  return { ...doc, content: doc.content.map(copy) };
}

/** The label an exporter should print beside this node, if any. */
export function elementNumberOf(node) {
  const v = node?.attrs?.[ELEMENT_NUMBER_ATTR];
  return typeof v === 'string' && v !== '' ? v : null;
}
