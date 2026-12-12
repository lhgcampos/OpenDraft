import { openFileBytes } from '../utils/fileOps.js';
import { insertFountainText } from '../utils/pasteFountain.js';
import { pluginRegistry } from './registry.js';


/**
 * Ask the writer for one file and read its bytes.
 *
 * Resolves to null when the writer cancels. Filters narrow the desktop and web
 * pickers; phone and tablet pickers ignore them (they filter by type, and
 * would hide files they do not recognise), so check the file you get back.
 * Rejects, with the reason, when the file cannot be read.
 */
export async function pickFile(filters) {
  const cleaned = filters
    ?.map((f) => ({
      name: f.name,
      extensions: f.extensions.map((e) => e.trim().replace(/^\*?\./, '').toLowerCase()).filter(Boolean),
    }))
    .filter((f) => f.extensions.length > 0);
  const opened = await openFileBytes(cleaned && cleaned.length > 0 ? cleaned : undefined);
  if (!opened) return null;
  return { name: opened.name, bytes: opened.content };
}

/**
 * Parse `text` as Fountain and insert it at the cursor of `editor` (by
 * default the script open now).
 *
 * Scene headings, cues, dialogue and transitions arrive as those elements; a
 * single line of plain prose goes in as text at the caret, inside the element
 * the caret is in. Prefix a paragraph with `!` to force it to be Action.
 *
 * Returns false, changing nothing, when there is no open script, it is
 * read-only, `text` holds nothing to insert, or the editor will not take it
 * where the selection is.
 */
export function insertFountain(text, editor = pluginRegistry.getEditor()) {
  if (!editor || editor.isDestroyed || !editor.isEditable) return false;
  return insertFountainText(editor, text) === 'inserted';
}
