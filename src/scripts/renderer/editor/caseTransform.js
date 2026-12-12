/**
 * Whether a selection should be raised to capitals or dropped out of them.
 * Already all-caps means the writer is toggling it back off.
 */
export function shouldUpperCase(text) {
  return text !== text.toUpperCase();
}

/**
 * Rewrites the case of every text node between `from` and `to`. Returns whether
 * anything changed, so a caller can leave the document untouched when nothing
 * would move — an all-digit selection, say.
 */
export function applyCaseToRange(
  tr,
  doc,
  from,
  to,
  upper,
) {
  let changed = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !node.text) return true;
    // Only the part of this text node that is actually selected.
    const start = Math.max(pos, from);
    const end = Math.min(pos + node.nodeSize, to);
    if (start >= end) return true;
    const slice = node.text.slice(start - pos, end - pos);
    const next = upper ? slice.toUpperCase() : slice.toLowerCase();
    if (next === slice) return true;
    // Mapped, because a case change is not always length-preserving — German ß
    // upper-cases to SS — and an earlier rewrite in this same pass may already
    // have shifted everything after it.
    tr.replaceWith(
      tr.mapping.map(start),
      tr.mapping.map(end),
      tr.doc.type.schema.text(next, node.marks),
    );
    changed = true;
    return true;
  });
  return changed;
}
