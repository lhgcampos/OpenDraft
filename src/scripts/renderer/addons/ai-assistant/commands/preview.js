/**
 * The blocks a plain-text op puts in the script. A newline starts a new block,
 * as the real insert splits it, so the preview and the block limit count what
 * the writer will actually get.
 */
export function previewTextLines(op) {
  return op.text.split(/\r?\n/);
}


export function createPreviewAdapter(context) {
  const ops = [];
  const adapter = {
    context: () => context,
    insertBlocks: (blocks) => { ops.push({ kind: 'blocks', blocks }); },
    setElement: (type) => { ops.push({ kind: 'element', type }); },
    replaceSelection: (text, element) => { ops.push({ kind: 'replace', text, element }); },
    insertText: (text) => { ops.push({ kind: 'text', text }); },
    // Undoing or redoing a change that was never applied is not a preview.
    undo: () => {},
    redo: () => {},
  };
  return { adapter, ops };
}
