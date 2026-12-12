import { bundledAssetUrl } from '../buildEnvironment.js';


/** One shaped glyph, in font units. */


let loading = null;

async function instantiate() {
  const [{ default: createHarfBuzz }, { default: hbjs }] = await Promise.all([
    import('harfbuzzjs/hb.js'),
    import('harfbuzzjs/hbjs.js'),
  ]);

  // In the app the binary is a bundled asset and has to be fetched; handing
  // the bytes over keeps Emscripten from guessing at a path. Under Node — the
  // tests — there is nothing to fetch it from, and Emscripten finds the file
  // next to its own script instead.
  let wasmBinary;
  try {
    const response = await fetch(bundledAssetUrl('assets/hb.wasm'));
    if (response.ok) wasmBinary = await response.arrayBuffer();
  } catch {
    // Left to Emscripten's own lookup below.
  }

  const module = await createHarfBuzz(wasmBinary ? { wasmBinary } : undefined);
  return hbjs(module);
}

/**
 * HarfBuzz, loaded once per session, or null when it cannot be.
 *
 * A failure is not cached: a WebView that refused the module once (a memory
 * spike, a cancelled fetch) gets another try on the next export.
 */
export function loadHarfBuzz() {
  if (!loading) {
    loading = instantiate().catch((error) => {
      console.warn('[textShaping] HarfBuzz could not be loaded; Indic text will be reordered but not shaped', error);
      loading = null;
      return null;
    });
  }
  return loading;
}

/** Shaping fonts already built, by the font bytes' cache key. */
const fonts = new Map();

/**
 * Build a shaping font from a TrueType file, or null if HarfBuzz is not
 * available. Kept by `key`, so a face used on every export is parsed once —
 * `bytes` is only called on the first.
 */
export async function shapingFont(key, bytes) {
  const known = fonts.get(key);
  if (known) return known;

  const hb = await loadHarfBuzz();
  if (!hb) return null;

  let face;
  let font;
  try {
    const blob = hb.createBlob(bytes());
    face = hb.createFace(blob, 0);
    font = hb.createFont(face);
    // The face and font hold their own references; the blob handle can go.
    blob.destroy();
  } catch (error) {
    console.warn(`[textShaping] could not load ${key} for shaping`, error);
    return null;
  }

  const shaping = {
    upem: face.upem || 1000,
    shape(text, script) {
      const buffer = hb.createBuffer();
      try {
        buffer.addText(text);
        // Script and direction are set rather than guessed: a piece that opens
        // with a space or a digit would otherwise be guessed as Common, and
        // the Indic shaper would never run.
        buffer.setDirection('ltr');
        buffer.setScript(script);
        buffer.guessSegmentProperties(); // fills in the language only
        hb.shape(font, buffer);
        return buffer.json().map((glyph) => ({
          gid: glyph.g,
          cluster: glyph.cl,
          xAdvance: glyph.ax,
          xOffset: glyph.dx,
          yOffset: glyph.dy,
        }));
      } finally {
        buffer.destroy();
      }
    },
  };
  fonts.set(key, shaping);
  return shaping;
}
