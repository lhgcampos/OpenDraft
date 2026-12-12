import { getCustomFontBytes, isCustomFamily } from '../services/customFonts.js';


/** A family that is in the document, keyed for lookup while drawing. */


const STYLES = [
  { style: 'normal', bold: false, italic: false },
  { style: 'bold', bold: true, italic: false },
  { style: 'italic', bold: false, italic: true },
  { style: 'bolditalic', bold: true, italic: true },
];

function toBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000; // a whole font at once overflows the argument stack
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** jsPDF writes the id into the PDF, so keep it to characters a name can hold. */
function fontId(family) {
  return family.replace(/[^A-Za-z0-9]+/g, '') || 'CustomFont';
}

/**
 * Embed every named family that turns out to be one of the writer's own.
 *
 * Returns a lookup from lowercased family name to the face to draw in; families
 * that aren't installed here are simply absent, and the caller falls back to the
 * built-in faces exactly as before. An embedding that fails is logged and left
 * out for the same reason — a broken font must not cost the writer the export.
 */
export function embedCustomFonts(pdf, families) {
  const embedded = new Map();
  const seen = new Set();

  for (const family of families) {
    const name = (family || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isCustomFamily(name)) continue;

    try {
      const id = fontId(name);
      let any = false;
      for (const { style, bold, italic } of STYLES) {
        const bytes = getCustomFontBytes(name, { bold, italic });
        if (!bytes) continue;
        const vfsName = `${id}-${style}.ttf`;
        pdf.addFileToVFS(vfsName, toBase64(new Uint8Array(bytes)));
        pdf.addFont(vfsName, id, style);
        any = true;
      }
      if (any) embedded.set(key, { id });
    } catch (err) {
      console.warn(`[pdf] "${name}" could not be embedded; falling back to a built-in face:`, err);
    }
  }
  return embedded;
}
