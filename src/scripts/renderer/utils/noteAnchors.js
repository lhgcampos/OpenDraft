/** First mark for every note, including nonprinting blocks and nested content.
 * Reports use the top-level index; editor navigation uses the immutable PM position. */
export function noteAnchors(doc) {
  const found = new Map();
  const collect = (marks, nodeIndex, position) => {
    for (const mark of marks ?? []) {
      const type = typeof mark.type === 'string' ? mark.type : mark.type.name;
      const id = type === 'scriptNote' ? mark.attrs?.noteId : null;
      if (typeof id === 'string' && !found.has(id)) found.set(id, { nodeIndex, position });
    }
  };
  if ('descendants' in doc) {
    (doc ).forEach((node, offset, index) => {
      collect(node.marks, index, offset);
      node.descendants((child, position) => { collect(child.marks, index, offset + 1 + position); });
    });
  } else {
    const visit = (node, index) => {
      collect(node.marks, index, null);
      for (const child of node.content ?? []) visit(child, index);
    };
    (doc.content ?? []).forEach(visit);
  }
  return found;
}
