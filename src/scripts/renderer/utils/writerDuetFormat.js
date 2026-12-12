import { createDefaultRule, } from '../stores/formattingTypes.js';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate.js';

/** WriterDuet line type (lower-cased) → OpenDraft block type. */
const WRITERDUET_LINE_TYPES = {
  slugline: 'sceneHeading',
  'scene heading': 'sceneHeading',
  sceneheading: 'sceneHeading',
  action: 'action',
  character: 'character',
  editdialogname: 'character',
  dialogue: 'dialogue',
  dialog: 'dialogue',
  editdialogcontent: 'dialogue',
  parenthetical: 'parenthetical',
  editdialogparen: 'parenthetical',
  transition: 'transition',
  shot: 'shot',
  // i18n-ignore import-format data key, not UI text
  text: 'general',
  general: 'general',
  note: 'note',
  lyrics: 'lyrics',
  act: 'newAct',
  'new act': 'newAct',
  endact: 'endOfAct',
  'end of act': 'endOfAct',
  outline: 'section',
  sequence: 'section',
};

const PX_PER_INCH = 96;
const PAGE_WIDTH = 8.5;
const POINTS_PER_LINE = 12;


const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const objectAt = (root, ...keys) => {
  let at = root;
  for (const key of keys) at = isObject(at) ? at[key] : undefined;
  return isObject(at) ? at : {};
};
const isOn = (value) => value === true || value === 2 || value === '2';
const isOff = (value) => value === false || value === 0;
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const inches = (px) => Math.round((px / PX_PER_INCH) * 100) / 100;


/** The OpenDraft element a WriterDuet type is, or null when it has none. */
export function writerDuetElement(type) {
  const key = type.trim().toLowerCase();
  // Own keys only: a type named "constructor" or "toString" is not an element.
  return Object.hasOwn(WRITERDUET_LINE_TYPES, key) ? WRITERDUET_LINE_TYPES[key] : null;
}

export function writerDuetFormat(formatting) {
  const types = objectAt(formatting, 'types');
  const alignment = objectAt(formatting, 'alignment', 'types');
  const linesBefore = objectAt(formatting, 'lines_before', 'types');
  const page = objectAt(formatting, 'margins', 'pages', 'pageMargins');
  const columns = objectAt(formatting, 'postv4', 'margins', 'columns', 'column', '0', 'types');
  const customs = objectAt(formatting, 'custom_line_types', 'list');

  const left = finite(page.left) ?? 144;
  const right = finite(page.right) ?? 96;
  const pageLayout = {};
  if (finite(page.left) !== null) pageLayout.leftMargin = inches(left);
  if (finite(page.right) !== null) pageLayout.rightMargin = inches(right);
  if (finite(page.top) !== null) pageLayout.topMargin = (page.top ) * 0.75;
  if (finite(page.bottom) !== null) pageLayout.bottomMargin = (page.bottom ) * 0.75;

  const forceBreakBefore = [];
  const lineHeightMultiplier = {};

  /** What WriterDuet says about one of its types, as a patch for the element `id`. */
  const patchFor = (type, id) => {
    const patch = {};
    const style = objectAt(types, type);
    if (isOn(style.caps)) patch.textTransform = 'uppercase';
    else if (isOff(style.caps)) patch.textTransform = 'none';
    for (const flag of ['bold', 'italic', 'underline'] ) {
      if (isOn(style[flag])) patch[flag] = true;
      else if (isOff(style[flag])) patch[flag] = false;
    }
    if (typeof style.color === 'string' && /^#[0-9a-f]{6}$/i.test(style.color) && style.color.toLowerCase() !== '#000000') {
      patch.textColor = style.color;
    }
    if (typeof style.highlightColor === 'string' && /^#[0-9a-f]{6}$/i.test(style.highlightColor)) {
      patch.backgroundColor = style.highlightColor;
    }
    if (typeof style['font-family'] === 'string' && style['font-family'].trim()) patch.fontFamily = style['font-family'].trim();
    if (isOn(style.double_space)) lineHeightMultiplier[id] = 2;
    if (isOn(style.page_break)) forceBreakBefore.push(id);

    const align = alignment[type];
    if (align === 'left' || align === 'center' || align === 'right' || align === 'justify') patch.textAlign = align;
    const lines = finite(linesBefore[type]);
    if (lines !== null && lines >= 0) patch.marginTop = lines * POINTS_PER_LINE;
    const column = objectAt(columns, type);
    const indentLeft = finite(column.left);
    const indentRight = finite(column.right);
    if (indentLeft !== null) patch.leftIndent = inches(left + indentLeft);
    if (indentRight !== null) patch.rightIndent = Math.round((PAGE_WIDTH - (right + indentRight) / PX_PER_INCH) * 100) / 100;
    return patch;
  };

  const rules = {};
  for (const type of new Set([...Object.keys(types), ...Object.keys(alignment), ...Object.keys(linesBefore), ...Object.keys(columns)])) {
    const id = writerDuetElement(type);
    if (id && INDUSTRY_STANDARD_TEMPLATE.rules[id]) rules[id] = { ...rules[id], ...patchFor(type, id) };
  }

  // The writer's own elements that are imported. Enter and Tab may only lead
  // to one of these or to a built-in element: a removed type, or Image and
  // Outline, has no element here to lead to.
  const kept = Object.entries(customs).filter(
    (pair) => isObject(pair[1]) && !pair[1].removed && pair[1].typeId === undefined && !writerDuetElement(pair[0]),
  );
  const keptKeys = new Set(kept.map(([key]) => key));
  const next = (value) => (typeof value !== 'string' ? null : keptKeys.has(value) ? value : writerDuetElement(value));

  const customRules = {};
  for (const [key, entry] of kept) {
    const label = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : key;
    const base = writerDuetElement(String(entry.behaves_like ?? '')) ?? 'action';
    const baseRule = INDUSTRY_STANDARD_TEMPLATE.rules[base] ?? createDefaultRule(key, label, false);
    customRules[key] = {
      ...structuredClone(baseRule),
      ...patchFor(key, key),
      id: key,
      label,
      isBuiltIn: false,
      enabled: true,
      placeholder: '',
      nextOnEnter: next(entry.enter) ?? key,
      nextOnTab: next(entry.tab),
    };
  }

  return { rules, customRules, pageLayout, forceBreakBefore, lineHeightMultiplier };
}
