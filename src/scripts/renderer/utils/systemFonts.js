/**
 * Installed-font lookup for the PDF exporter (desktop app only).
 *
 * For a script the exporter bundles no font for, the desktop app can ask the
 * operating system for an installed font that covers the text. The Rust side
 * only returns single-face TrueType files, because that is all jsPDF can embed.
 *
 * Everywhere else — the browser, iOS, Android — there is nothing to ask, and
 * this resolves to null at once. Any failure also resolves to null: a missing
 * fallback font must never stop an export.
 */
import { getDesktop } from '../desktop/bridge.js';
import { isDesktopApp } from '../services/platform.js';

/**
 * Bytes of an installed TrueType font that covers every visible character of
 * `text`, preferring the requested weight and slant, or null when there is
 * none (or this build cannot look).
 */
export async function systemFontForText(
  text,
  bold,
  italic,
) {
  try {
    if (!isDesktopApp()) return null;
    if (!text || !text.trim()) return null;

    const result = await getDesktop().findSystemFont({
      text,
      bold,
      italic,
    });
    if (result == null) return null;
    const bytes = result instanceof Uint8Array ? result : new Uint8Array(result );
    return bytes.length > 0 ? bytes : null;
  } catch (err) {
    console.warn('[systemFonts] system font lookup failed:', err);
    return null;
  }
}
