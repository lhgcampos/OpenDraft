/** The node type name for an inline hard break. */
export const BREAK_TYPE = 'hardBreak';

// ── JSON side ───────────────────────────────────────────────────────────────

/**
 * Plain text of a JSON node, with `hardBreak` rendered as a newline.
 *
 * Recurses through container nodes (dual dialogue columns, AV cells) so a
 * single call covers nested structures. Leaves that are neither text nor a
 * break contribute nothing, which matches how they render.
 */
export function jsonBlockText(node) {
  if (!node) return '';
  if (node.type === BREAK_TYPE) return '\n';
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  let out = '';
  for (const child of node.content) out += jsonBlockText(child);
  return out;
}

/** The block's text split into the lines the hard breaks divide it into. */
export function jsonBlockLines(node) {
  return jsonBlockText(node).split('\n');
}

/** True when the node contains a hard break at any depth. */
export function jsonHasBreak(node) {
  if (!node) return false;
  if (node.type === BREAK_TYPE) return true;
  if (!Array.isArray(node.content)) return false;
  return node.content.some(jsonHasBreak);
}

/**
 * One styled run per inline child. A hard break becomes an empty run flagged
 * `isBreak`, so serializers that have a native line-break primitive (DOCX
 * `TextRun({break:1})`, FDX `&#10;`) can emit it, and those that wrap text
 * themselves (PDF) can force a line boundary.
 *
 * A node with no content yields a single empty run — callers rely on that to
 * render a blank line rather than nothing at all.
 */


/** The highlighter's own default, and what a colourless `<mark>` shows as. */
export const DEFAULT_HIGHLIGHT = '#ffff00';

const EMPTY_RUN = { text: '', bold: false, italic: false, underline: false, strike: false, isBreak: false };

export function jsonBlockRuns(node) {
  if (!node || !Array.isArray(node.content) || node.content.length === 0) {
    return [{ ...EMPTY_RUN }];
  }
  return node.content.map((child) => {
    if (child.type === BREAK_TYPE) return { ...EMPTY_RUN, isBreak: true };
    let bold = false, italic = false, underline = false, strike = false;
    let fontFamily;
    let revision;
    let color;
    let highlight;
    if (child.marks) {
      for (const mark of child.marks) {
        if (mark.type === 'bold') bold = true;
        if (mark.type === 'italic') italic = true;
        if (mark.type === 'underline') underline = true;
        if (mark.type === 'strike') strike = true;
        if (mark.type === 'textStyle' && typeof mark.attrs?.fontFamily === 'string') {
          fontFamily = mark.attrs.fontFamily;
        }
        // Revision Mode keeps the revision on textStyle (see editor/revisionMarks).
        if (mark.type === 'textStyle' && typeof mark.attrs?.revision === 'string' && mark.attrs.revision) {
          revision = mark.attrs.revision;
        }
        if (mark.type === 'textStyle' && typeof mark.attrs?.color === 'string' && mark.attrs.color.trim()) {
          color = mark.attrs.color;
        }
        if (mark.type === 'highlight') {
          const c = mark.attrs?.color;
          highlight = typeof c === 'string' && c.trim() ? c : DEFAULT_HIGHLIGHT;
        }
      }
    }
    return {
      text: child.text || '', bold, italic, underline, strike, isBreak: false, fontFamily,
      ...(revision ? { revision } : {}),
      ...(color ? { color } : {}),
      ...(highlight ? { highlight } : {}),
    };
  });
}

/**
 * Coalesce neighbouring runs that carry identical formatting.
 *
 * {@link jsonBlockRuns} returns one run per inline child, and importers routinely
 * produce several children with the same marks — an FDX scene heading arrives as
 * `<Text Style="Bold">47 </Text><Text Style="Bold">EXT. FOO</Text>`. A delimiter-based
 * exporter must not emit those separately, or the output reads `**47 ****EXT. FOO**`,
 * which no longer parses back as one bold run.
 *
 * Breaks are never merged — they are boundaries, not text.
 *
 * Colour and highlight are deliberately not compared: the only caller is the
 * Fountain exporter, which cannot write either, and splitting on them would
 * bring back exactly the `****` seams this exists to prevent.
 */
export function mergeRuns(runs) {
  const merged = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !prev.isBreak &&
      !run.isBreak &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.underline === run.underline &&
      prev.strike === run.strike &&
      prev.fontFamily === run.fontFamily
    ) {
      merged[merged.length - 1] = { ...prev, text: prev.text + run.text };
      continue;
    }
    merged.push({ ...run });
  }
  return merged;
}

// ── ProseMirror side ────────────────────────────────────────────────────────

/**
 * The document range covering a block node's inline content.
 *
 * Always use this instead of `pos + 1 + node.textContent.length`. That form is
 * off by one per inline atom, and the resulting short range makes `insertText`
 * leave the tail of the block behind — duplicating it. Deriving from
 * `nodeSize` is correct regardless of what inline nodes the block contains.
 */
export function blockContentRange(node, pos) {
  return { from: pos + 1, to: pos + node.nodeSize - 1 };
}

// ── Normalization ───────────────────────────────────────────────────────────

/**
 * Collapse hard breaks (and the whitespace around them) into single spaces.
 *
 * For contexts that are one line by definition: a character-cue lookup key, a
 * scene-heading being parsed for location and time of day, a one-line UI label,
 * or a target format whose syntax a newline would break (a Fountain transition,
 * an FDX Character paragraph).
 */
export function singleLine(text) {
  return text.replace(/\s*\n\s*/g, ' ').trim();
}

/**
 * Canonical lookup key for a character cue: one line, extensions like
 * `(CONT'D)` or `(V.O.)` removed, uppercased.
 *
 * This regex was copy-pasted across a dozen components. Any site that compares
 * a cue against a stored name must use this same normalization on BOTH sides or
 * the match silently fails.
 */
export function characterKey(raw) {
  return singleLine(raw).replace(/\s*\([^)]*\)\s*/g, '').trim().toUpperCase();
}
