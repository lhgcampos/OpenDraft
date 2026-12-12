let testRun = 0;
import { setBrowserGlobal, restoreBrowserGlobals } from '../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
/**
 * A Hindi screenplay, exported.
 *
 * Issue #128: Devanagari did not come out of the PDF mangled, it came out
 * missing. The only embedded face was DejaVu Sans Mono, which has no
 * Devanagari at all, so every character of it reached a font with nothing to
 * draw it with and the page came back blank where the dialogue had been.
 *
 * These tests run the real jsPDF, read the produced bytes, and check three
 * things the writer would otherwise have to check by eye: that a Devanagari
 * face is embedded, that the characters they typed can be copied back out of
 * the file, and that what is actually painted is in drawing order rather than
 * storage order — which is the difference between हिन्दी and हनि्दी.
 *
 */
import { describe, it, beforeEach, mock } from 'node:test';
import { expect } from 'expect';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';


/** saveFile reaches for Tauri or the DOM; capture the bytes instead. */
const saved = [];
const actual1 = await import("./fileOps.js");
const replacement1 = await (() => ({
  saveFile: spies.fn(async (data) => { saved.push(data); return true; }),
}))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("./fileOps.js", { defaultExport: default1, namedExports: named1 });
const { DEFAULT_PAGE_LAYOUT } = await import("../stores/editorStore.js");
const { reorderDevanagari } = await import("./devanagari.js");


/** jsPDF binds atob/btoa off `window` at module load — see exportFonts.integration.test.ts. */
const testWindow = globalThis.window ;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

/**
 * The bundled fonts, served off disk — see pdfExporter.unicode.test.ts.
 *
 * Re-installed before every test, because one of them below replaces it with a
 * fetch that fails and the rest must not inherit that.
 */
beforeEach(() => {
  setBrowserGlobal('fetch', spies.fn(async (url) => {
    try {
      const bytes = readFileSync(join(import.meta.dirname, '../../../public', url));
      return {
        ok: true,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    } catch {
      return { ok: false };
    }
  }));
});

const text = (s) => ({ type: 'text', text: s });

const HINDI_LINE = 'हिन्दी फ़िल्म';

const hindi = {
  type: 'doc',
  content: [
    { type: 'sceneHeading', content: [text('अंदर। पुस्तकालय — दिन')] },
    { type: 'action', content: [text('एक लेखक टाइप कर रहा है।')] },
    { type: 'character', content: [text('लेखक')] },
    { type: 'dialogue', content: [text('मैं जो भी लिखूँ, कुछ भी नहीं होता।')] },
  ],
};

const { exportPDF } = await import(`./pdfExporter.js?test-run=${testRun}`);

async function exportBytes(doc, title = 'Test', options) {
  saved.length = 0;
  await exportPDF(doc, title, DEFAULT_PAGE_LAYOUT, options);
  return Buffer.from(saved[0]).toString('latin1');
}

/** A run of UTF-16BE hex, as a ToUnicode entry or an ActualText string holds it. */
function utf16FromHex(hex) {
  const units = [];
  for (let i = 0; i + 4 <= hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...units).replace(/^\uFEFF/, '');
}

/**
 * The code points a PDF says it can be copied back out as — see the Cyrillic
 * suite. A shaped glyph can stand for several characters (a conjunct's half
 * form is स् , not स), and a cluster drawn out of reading order carries its
 * typed text as ActualText; both are what a reader copies, so both count.
 */
function toUnicodeCodePoints(pdf) {
  const points = new Set();
  const add = (hex) => {
    for (const char of utf16FromHex(hex)) points.add(char.codePointAt(0));
  };
  for (const section of pdf.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of section[1].matchAll(/<[0-9a-fA-F]+>\s*<([0-9a-fA-F]+)>/g)) add(pair[1]);
  }
  for (const actual of pdf.matchAll(/\/ActualText\s*<([0-9a-fA-F]+)>/g)) add(actual[1]);
  return points;
}

/**
 * What the page actually paints, one text object at a time, in the order it
 * paints it.
 *
 * jsPDF writes text in a Standard 14 face as a literal `(string) Tj`, and a
 * shaped run is written as glyph ids in `[<…> -12 <…>] TJ` arrays, so the
 * embedded pieces are read back through the document's own ToUnicode map —
 * glyph by glyph, which is drawing order, not reading order. Only usable on a
 * document with a single embedded font — two of them have glyph codes that
 * collide.
 */
function paintedPieces(pdf) {
  const glyphs = new Map();
  for (const section of pdf.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of section[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      glyphs.set(parseInt(pair[1], 16), utf16FromHex(pair[2]));
    }
  }
  const fromGlyphs = (hex) => {
    let out = '';
    for (let i = 0; i < hex.length; i += 4) out += glyphs.get(parseInt(hex.slice(i, i + 4), 16)) ?? '\uFFFD';
    return out;
  };
  const pieces = [];
  for (const object of pdf.matchAll(/\nBT\n([\s\S]*?)\nET/g)) {
    let piece = '';
    const shown = /\(((?:\\.|[^()\\])*)\)\s*Tj|<([0-9a-fA-F]+)>\s*Tj|\[([^\]]*)\]\s*TJ/g;
    for (const op of object[1].matchAll(shown)) {
      if (op[1] !== undefined) piece += op[1].replace(/\\([()\\])/g, '$1');
      else if (op[2] !== undefined) piece += fromGlyphs(op[2]);
      else for (const hex of op[3].matchAll(/<([0-9a-fA-F]+)>/g)) piece += fromGlyphs(hex[1]);
    }
    if (piece) pieces.push(piece);
  }
  return pieces;
}

/**
 * The Devanagari a string is made of.
 *
 * Derived from the script's own text rather than listed by hand, so the
 * assertion cannot drift from what the document actually says — and so it
 * covers every character, not the ones someone remembered to type twice.
 */
const devanagariIn = (...texts) => new Set(
  [...texts.join('')].map((c) => c.codePointAt(0)).filter((cp) => cp >= 0x0900 && cp <= 0x097f),
);

describe('a Hindi screenplay', () => {
  it('embeds a Devanagari font, instead of one with no Devanagari in it', async () => {
    const pdf = await exportBytes(hindi);
    expect(pdf).toContain('/FontFile2'); // an embedded TrueType, not a Standard 14 reference
    expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*NotoSansDevanagari/);
    // DejaVu has no Devanagari; fetching it for this script would embed a face
    // that could only draw blanks.
    expect(pdf).not.toContain('DejaVuSansMono');
  });

  it('keeps every character the writer typed', async () => {
    const mapped = toUnicodeCodePoints(await exportBytes(hindi));
    for (const cp of devanagariIn(...hindi.content.map((n) => n.content[0].text))) {
      expect(mapped.has(cp)).toBe(true);
    }
  });

  it('paints the vowel signs where they are read, not where they are stored', async () => {
    const pdf = await exportBytes({
      type: 'doc',
      content: [{ type: 'action', content: [text(HINDI_LINE)] }],
    });
    // Stored as ह ि …; painted as ि ह …, because nothing downstream of jsPDF
    // will move it. HarfBuzz does the moving now (utils/textShaping); the
    // reordering in utils/indic is what it falls back on, and the two agree.
    // Compared decomposed: the फ़ glyph is the font's precomposed U+095E,
    // canonically the same as the फ + nukta typed here.
    const nfd = (s) => s.normalize('NFD');
    expect(paintedPieces(pdf).map(nfd)).toContain(nfd(reorderDevanagari(HINDI_LINE)));
    expect(reorderDevanagari(HINDI_LINE)).not.toBe(HINDI_LINE);
  });

  it('leaves a Latin word inside a Hindi line on the script face', async () => {
    const pdf = await exportBytes({
      type: 'doc',
      content: [{ type: 'action', content: [text('मैं CUT TO: लिख')] }],
    });
    // Three pieces, not one: the Latin keeps Courier's fixed cell instead of
    // being dragged into a proportional face with the Hindi.
    expect(paintedPieces(pdf)).toEqual(
      expect.arrayContaining([reorderDevanagari('मैं '), 'CUT TO: ', reorderDevanagari('लिख')]),
    );
  });

  it('embeds the bold weight for a bold scene heading, not just the regular one', async () => {
    const pdf = await exportBytes(hindi);
    // Two font programs: the scene heading is bold, the rest of the script is
    // not, and jsPDF embeds a subset per style it was asked to draw.
    expect(pdf.match(/\/FontFile2/g)?.length).toBe(2);
  });

  it('carries a Hindi title page and header through as text', async () => {
    const titled = {
      type: 'doc',
      content: [
        { type: 'titlePage', attrs: { field: 'title', tpTitle: true }, content: [text('आवारा')] },
        { type: 'titlePage', attrs: { field: 'author' }, content: [text('ख्वाजा अहमद अब्बास')] },
        ...hindi.content,
      ],
    };
    const mapped = toUnicodeCodePoints(await exportBytes(titled, 'आवारा', { documentTitle: 'आवारा' }));
    for (const cp of devanagariIn('आवारा', 'ख्वाजा अहमद अब्बास')) {
      expect(mapped.has(cp)).toBe(true);
    }
  });

  it('is unaffected by the document font — a face that cannot write it does not get to', async () => {
    const mapped = toUnicodeCodePoints(await exportBytes(hindi, 'Test', { documentFont: 'Times New Roman' }));
    for (const cp of devanagariIn('लेखक')) {
      expect(mapped.has(cp)).toBe(true);
    }
  });
});

describe('a font that will not load', () => {
  it('says so, instead of handing over a script with holes in it', async (testContext) => {
    // However the font came to be unreachable — a platform whose web view
    // serves assets differently, a stripped bundle, a corrupted file — the
    // writer must not find out from whoever they sent the PDF to. This is the
    // shape issue #128 was reported in, so it is the one failure that is never
    // allowed to be silent.
    setBrowserGlobal('fetch', spies.fn(async () => ({ ok: false })));
    testRun++;
    const fonts = await import(`./pdfUnicodeFont.js?font-case=${testRun}`);
    const isolated = mock.module('./pdfUnicodeFont.js', { namedExports: { ...fonts } });
    testContext.after(() => isolated.restore());
    const fresh = await import(`./pdfExporter.js?test-run=${testRun}`);

    saved.length = 0;
    const warning = await fresh.exportPDF(hindi, 'Test', DEFAULT_PAGE_LAYOUT);

    expect(warning).toMatch(/Devanagari font could not be loaded/);
    expect(saved).toHaveLength(1); // still written — a script is not lost over a font
  });

  it('says nothing when the font is there', async () => {
    saved.length = 0;
    expect(await exportPDF(hindi, 'Test', DEFAULT_PAGE_LAYOUT)).toBeUndefined();
  });
});

describe('the blocks that lay themselves out', () => {
  const cell = (s) => ({
    type: 'avCell', attrs: { side: 'video' }, content: [{ type: 'paragraph', content: [text(s)] }],
  });

  it('embeds a face for an AV body, which declares no runs of its own', async () => {
    const pdf = await exportBytes({
      type: 'doc',
      content: [{
        type: 'avBlock',
        content: [{
          type: 'avRow',
          content: [
            cell('कैमरा धीरे-धीरे पीछे जाता है।'),
            { type: 'avCell', attrs: { side: 'audio' }, content: [{ type: 'paragraph', content: [text('पृष्ठभूमि में संगीत।')] }] },
          ],
        }],
      }],
    });
    expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*NotoSansDevanagari/);
    const mapped = toUnicodeCodePoints(pdf);
    for (const cp of devanagariIn('कैमरा धीरे-धीरे पीछे जाता है।', 'पृष्ठभूमि में संगीत।')) {
      expect(mapped.has(cp)).toBe(true);
    }
  });

  it('embeds a face for dual dialogue, which declares none either', async () => {
    const column = (name, line) => ({
      type: 'dualColumn',
      content: [
        { type: 'character', content: [text(name)] },
        { type: 'dialogue', content: [text(line)] },
      ],
    });
    const pdf = await exportBytes({
      type: 'doc',
      content: [{ type: 'dualDialogue', content: [column('लेखक', 'मैं लिखता हूँ।'), column('संपादक', 'मैं काटता हूँ।')] }],
    });
    expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*NotoSansDevanagari/);
    const mapped = toUnicodeCodePoints(pdf);
    for (const cp of devanagariIn('लेखक', 'मैं लिखता हूँ।', 'संपादक', 'मैं काटता हूँ।')) {
      expect(mapped.has(cp)).toBe(true);
    }
  });
});

describe('a screenplay in two non-Latin scripts', () => {
  it('embeds a face for each, and sends each script to its own', async () => {
    const pdf = await exportBytes({
      type: 'doc',
      content: [
        { type: 'action', content: [text('Привет')] },
        { type: 'action', content: [text('नमस्ते')] },
      ],
    });
    expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*NotoSansDevanagari/);
    expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*DejaVuSansMono/);

    const mapped = toUnicodeCodePoints(pdf);
    for (const cp of [...'Привет', ...'नमस्ते'].map((c) => c.codePointAt(0))) {
      expect(mapped.has(cp)).toBe(true);
    }
  });
});
