// ProseMirror documents are immutable, so selection changes and repeated
// Outline jumps can reuse the positions until an edit replaces the document.
const byDocument = new WeakMap();

export function sceneHeadingPositions(doc) {
  const cached = byDocument.get(doc);
  if (cached) return cached;
  const positions = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'sceneHeading') positions.push(pos);
    return !node.isTextblock;
  });
  byDocument.set(doc, positions);
  return positions;
}
