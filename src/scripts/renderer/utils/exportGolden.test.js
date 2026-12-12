import { format as formatTestName } from 'node:util';
import { readFileSync } from 'node:fs';
/**
 * Golden output of every exporter, for a fixed set of scripts.
 *
 * Pins what PDF, FDX, DOCX, Fountain and OSF write today, so a change that is
 * meant to be additive — element numbering arrived this way — can show it left
 * every existing script's files exactly as they were. A diff in one of these
 * snapshots is a change in a file a writer would send out. Update a snapshot
 * only for an intentional format change.
 *
 * The PDF is pinned as the list of calls made on jsPDF, numbers rounded to a
 * hundredth of a point: the bytes carry a creation date, and the calls are
 * what decides what lands where on the page.
 *
 */
import { describe, it, beforeEach, mock } from 'node:test';
import { expect } from 'expect';

import JSZip from 'jszip';

// ── jsPDF, faked: log every call, answer the few that return something ──
const calls = [];

const fmt = (v) => {
  if (typeof v === 'number') return String(Math.round(v * 100) / 100);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(fmt).join(',')}]`;
  if (v && typeof v === 'object') {
    // Image data and font files are bulky and not what this test is about.
    return `{${Object.entries(v )
      .map(([k, x]) => `${k}:${typeof x === 'string' && x.length > 64 ? `<${x.length} chars>` : fmt(x)}`)
      .join(',')}}`;
  }
  return String(v);
};

const actual1 = {};
const replacement1 = await (() => {
  class FakeJsPDF {
     font = 'courier';
     style = 'normal';
    internal = { pages: [null, []]  };
    constructor(opts) {
      calls.push(`new ${fmt(opts)}`);
      return new Proxy(this, {
        get(target, prop, receiver) {
          const own = Reflect.get(target, prop, receiver);
          if (typeof prop !== 'string' || prop === 'internal' || prop === 'then') return own;
          if (typeof own === 'function') {
            return (...args) => {
              calls.push(`${prop}(${args.map(fmt).join(', ')})`);
              return (own ).apply(target, args);
            };
          }
          if (own !== undefined) return own;
          // Anything else the exporter draws with: logged, returns nothing.
          return (...args) => { calls.push(`${prop}(${args.map(fmt).join(', ')})`); };
        },
      });
    }
    setFont(font, style) { this.font = font; this.style = style ?? 'normal'; }
    getFont() { return { fontName: this.font, fontStyle: this.style }; }
    getTextWidth(text) { return 7.2 * text.length; }
    addPage() { this.internal.pages.push([]); }
    deletePage() { this.internal.pages.pop(); }
    output() { return new ArrayBuffer(0); }
  }
  return { default: FakeJsPDF, jsPDF: FakeJsPDF };
})(async () => actual1);
mock.module("jspdf", { namedExports: { jsPDF: replacement1.default } });

/** Captures the bytes `exportDocx` would have written to disk. */
const saved = { buf: null };
const actual2 = await import("./fileOps.js");
const replacement2 = await (() => ({
  saveFile: (data) => {
    saved.buf = data;
    return Promise.resolve(true);
  },
}))(async () => actual2);
const { default: default2, ...named2 } = { ...actual2, ...replacement2 };
mock.module("./fileOps.js", { defaultExport: default2, namedExports: named2 });

const { renderPDF } = await import("./pdfExporter.js");
const { exportFDX } = await import("./fdxExporter.js");
const { exportDocx } = await import("./docxExporter.js");
const { exportFountain } = await import("./fountainExporter.js");
const { exportOSF } = await import("./osfExporter.js");
const { DEFAULT_PAGE_LAYOUT: CURRENT_DEFAULT_PAGE_LAYOUT } = await import("../stores/editorStore.js");
// Existing A4 documents must keep their export geometry when new-document defaults change.
const DEFAULT_PAGE_LAYOUT = { ...CURRENT_DEFAULT_PAGE_LAYOUT, pageWidth: 8.26, pageHeight: 11.69, rightMargin: 0.76 };
const { useFormattingTemplateStore } = await import("../stores/formattingTemplateStore.js");
const { INDUSTRY_STANDARD_ID } = await import("../stores/formattingTypes.js");
const { RADIO_PLAY_ID } = await import("../stores/templates/radioPlayTemplate.js");
const { MULTICAM_SITCOM_ID } = await import("../stores/templates/multicamSitcomTemplate.js");
const { AV_SCRIPT_ID } = await import("../stores/templates/avScriptTemplate.js");
const { doc, block } = await import("../test/screenplaySchema.js");

// ── Fixtures ─────────────────────────────────────────────────────────────

const LONG = 'I have been waiting for this moment for a very long time, and I am not going to let '
  + 'anyone take it away from me now, not after everything we have been through together. ';

const heading = (text, attrs = {}) =>
  ({ type: 'sceneHeading', attrs, content: [{ type: 'text', text }] });
const custom = (id, label, text) =>
  ({ type: 'customElement', attrs: { customTypeId: id, customLabel: label }, content: [{ type: 'text', text }] });
const speech = (who, ...lines) =>
  [block('character', who), ...lines.map((l) => block('dialogue', l))];
const dual = (left, right) => ({
  type: 'dualDialogue',
  content: [{ type: 'dualDialogueColumn', content: left }, { type: 'dualDialogueColumn', content: right }],
});
const rev = (text) =>
  ({ type: 'text', text, marks: [{ type: 'textStyle', attrs: { revision: 'Blue' } }] });

/** A run of scenes long enough to turn several pages and split a speech. */
function feature(scenes) {
  const out = [];
  for (let s = 1; s <= scenes; s++) {
    out.push(heading(`INT. ROOM ${s} - DAY`, { sceneNumber: String(s) }));
    out.push(block('action', `Scene ${s} opens on a quiet room. Dust hangs in the light.`));
    out.push(...speech('MARA', 'Where were you?'));
    out.push(block('parenthetical', '(beat)'));
    out.push(block('dialogue', s % 3 === 0 ? LONG.repeat(4) : 'Never mind.'));
    out.push(...speech('JONAH', 'Out.'));
    if (s % 4 === 0) out.push(block('transition', 'CUT TO:'));
  }
  return out;
}


const FIXTURES = [
  {
    name: 'feature',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: true,
    doc: doc(...feature(9)),
  },
  {
    name: 'feature-no-scene-numbers',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: false,
    doc: doc(...feature(4)),
  },
  {
    // A speech too long for one page: (MORE) at the foot, CONT'D at the head.
    name: 'split-speech',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: true,
    doc: doc(
      heading('INT. COURTROOM - DAY', { sceneNumber: '1' }),
      block('action', 'The room falls silent.'),
      ...speech('MARA', ...Array.from({ length: 12 }, () => LONG)),
      ...speech('JONAH', 'Objection.'),
    ),
  },
  {
    name: 'dual-dialogue',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: true,
    doc: doc(
      heading('EXT. STREET - NIGHT', { sceneNumber: '1' }),
      block('action', 'Two people talk over each other.'),
      dual(speech('MARA', 'We should go before it gets dark out there tonight.'),
        speech('JONAH', 'Not until the others are back.')),
      ...speech('MARA', 'Fine.'),
    ),
  },
  {
    name: 'revisions',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: true,
    doc: doc(
      heading('INT. OFFICE - DAY', { sceneNumber: '1' }),
      { type: 'action', content: [{ type: 'text', text: 'The phone rings. ' }, rev('Nobody answers it.')] },
      block('character', 'BOSS'),
      { type: 'dialogue', content: [rev('Somebody get that.')] },
    ),
  },
  {
    name: 'locked-omitted-scenes',
    templateId: INDUSTRY_STANDARD_ID,
    sceneNumbersVisible: true,
    doc: doc(
      heading('INT. HALL - DAY', { sceneNumber: '1' }),
      block('action', 'A long corridor.'),
      heading('OMITTED', { sceneNumber: '2', omitted: true }),
      heading('INT. HALL - LATER', { sceneNumber: '2A' }),
      ...speech('MARA', 'Again.'),
      heading('INT. STAIRS - DAY', { sceneNumber: '3' }),
      block('action', 'Footsteps.'),
    ),
  },
  {
    name: 'radio-play',
    templateId: RADIO_PLAY_ID,
    sceneNumbersVisible: true,
    doc: doc(
      heading('SCENE 1', { sceneNumber: '1' }),
      custom('soundEffect', 'Sound Effect', 'SFX: WAVES CRASHING ON A ROCKY SHORE.'),
      custom('musicCue', 'Music Cue', 'MUSIC: SLOW STRINGS, SOMBER.'),
      ...speech('NARRATOR', 'On a cold morning in October...'),
      ...speech('MARA', 'Who is there?'),
      custom('soundEffect', 'Sound Effect', 'SFX: A DOOR CREAKS.'),
      heading('SCENE 2', { sceneNumber: '2' }),
      ...speech('JONAH', 'Only me.'),
    ),
  },
  {
    name: 'multicam-sitcom',
    templateId: MULTICAM_SITCOM_ID,
    sceneNumbersVisible: true,
    doc: doc(
      block('newAct', 'ACT ONE'),
      heading('INT. KITCHEN - DAY', { sceneNumber: 'A' }),
      block('action', 'Mara burns the toast.'),
      ...speech('MARA', 'Nobody saw that.'),
      ...speech('JONAH', 'Everybody saw that.'),
      block('endOfAct', 'END OF ACT ONE'),
    ),
  },
  {
    name: 'av-script',
    templateId: AV_SCRIPT_ID,
    sceneNumbersVisible: false,
    doc: doc(
      block('action', 'Opening.'),
      {
        type: 'avBlock',
        content: [1, 2].map((n) => ({
          type: 'avRow',
          attrs: { duration: '0:05', shot: null, start: null },
          content: [
            { type: 'avCell', attrs: { side: 'video' }, content: [{ type: 'avPara', content: [{ type: 'text', text: `Wide shot ${n}.` }] }] },
            { type: 'avCell', attrs: { side: 'audio' }, content: [{ type: 'avPara', content: [{ type: 'text', text: `Narration ${n}.` }] }] },
          ],
        })),
      },
    ),
  },
];

// ── Runners ──────────────────────────────────────────────────────────────

const SNAP = (fixture, ext) => new URL(`./__snapshots__/exportGolden/${fixture}.${ext}`, import.meta.url);

async function docxXml(d) {
  await exportDocx(d, 'Golden', DEFAULT_PAGE_LAYOUT);
  const bytes = saved.buf;
  if (!bytes) throw new Error('exportDocx wrote nothing');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('docx has no word/document.xml');
  // One element per line, so a snapshot diff points at the paragraph that moved.
  return xml.replace(/></g, '>\n<');
}

beforeEach(() => {
  calls.length = 0;
  saved.buf = null;
});

for (const row of FIXTURES) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('golden export: $name').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  describe(formatTestName(title, ...values.slice(0, count)), () => ((f) => {
  beforeEach(() => {
    useFormattingTemplateStore.setState({ activeTemplateId: f.templateId });
  });

  it('PDF', async () => {
    await renderPDF(f.doc, 'Golden', DEFAULT_PAGE_LAYOUT, { sceneNumbersVisible: f.sceneNumbersVisible });
    expect(calls.join('\n') + '\n').toBe(readFileSync(SNAP(f.name, 'pdf.txt'), 'utf8'));
  });

  it('FDX', async () => {
    const out = exportFDX(f.doc, 'Golden', undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, { sceneNumbersVisible: f.sceneNumbersVisible });
    expect(out).toBe(readFileSync(SNAP(f.name, 'fdx'), 'utf8'));
  });

  it('DOCX', async () => {
    expect(await docxXml(f.doc)).toBe(readFileSync(SNAP(f.name, 'docx.xml'), 'utf8'));
  });

  it('Fountain', async () => {
    const out = exportFountain(f.doc, { sceneNumbersVisible: f.sceneNumbersVisible });
    expect(out).toBe(readFileSync(SNAP(f.name, 'fountain'), 'utf8'));
  });

  it('OSF', async () => {
    const out = exportOSF(f.doc, { sceneNumbers: { visible: f.sceneNumbersVisible, locked: false } });
    expect(out).toBe(readFileSync(SNAP(f.name, 'osf'), 'utf8'));
  });
})(...values));
};

// ── Numbering on ─────────────────────────────────────────────────────────
//
// The same promise from the other side: turning element numbers on adds the
// numbers and moves nothing else. Every line of the script lands on the same
// page at the same place, and a split speech is still split where it was.

const { PODCAST_ID } = await import("../stores/templates/podcastTemplate.js");
const { withElementNumbers, getElementNumberingRules } = await import("./elementNumbers.js");
const { DOMParser: XmldomDOMParser } = await import("@xmldom/xmldom");

const podcast = doc(
  heading('SCENE 1', { sceneNumber: '1' }),
  custom('soundEffect', 'Sound Effect', 'SFX: RAIN ON A TIN ROOF.'),
  ...speech('HOST', 'Welcome back. Tonight, a story about a lighthouse.'),
  custom('musicCue', 'Music Cue', 'MUSIC: THEME IN, THEN UNDER.'),
  ...speech('KEEPER', ...Array.from({ length: 12 }, () => LONG)),
  dual(speech('HOST', 'Then why are we here?'), speech('KEEPER', 'Because someone just did.')),
  block('character', 'HOST'),
  { type: 'dialogue', content: [{ type: 'text', text: 'Listen. ' }, rev('Footsteps.')] },
  heading('SCENE 2', { sceneNumber: '2' }),
  custom('soundEffect', 'Sound Effect', 'SFX: A DOOR SLAMS.'),
  ...speech('KEEPER', 'Run.'),
);

/** Every numbered paragraph's label, in order, as the exporters are given them. */
function podcastLabels() {
  const out = [];
  const walk = (nodes) => {
    for (const n of nodes ?? []) {
      const v = n.attrs?.elementNumber;
      if (typeof v === 'string') out.push(v);
      walk(n.content);
    }
  };
  walk(withElementNumbers(podcast, { visible: true, sceneNumbersVisible: true }).content);
  return out;
}

async function pdfCalls(d, elementNumbersVisible) {
  calls.length = 0;
  await renderPDF(d, 'Golden', DEFAULT_PAGE_LAYOUT, { sceneNumbersVisible: true, elementNumbersVisible });
  return [...calls];
}

describe('golden export: podcast, numbering on', () => {
  beforeEach(() => {
    useFormattingTemplateStore.setState({ activeTemplateId: PODCAST_ID });
  });

  it('numbers dialogue through the script, and FX and MX cues on their own', () => {
    expect(podcastLabels()).toEqual([
      'FX 1', '1', 'MX 1',
      ...Array.from({ length: 12 }, (_v, k) => String(k + 2)),
      '14', '15', '16', 'FX 2', '17',
    ]);
  });

  it('PDF: every line lands exactly where it did without numbers', async () => {
    const off = await pdfCalls(podcast, false);
    const on = await pdfCalls(podcast, true);
    const layout = (cs) => cs.filter((c) => c.startsWith('text(') || c.startsWith('addPage'));
    // The output without numbers must appear, call for call and in order,
    // inside the output with them; whatever is left over is the numbers.
    const extra = [];
    const base = layout(off);
    let k = 0;
    for (const c of layout(on)) {
      if (k < base.length && c === base[k]) k++;
      else extra.push(c);
    }
    expect(k).toBe(base.length);
    const drawn = extra.map((c) => JSON.parse(/^text\(("(?:[^"\\]|\\.)*")/.exec(c)?.[1] ?? 'null'));
    // One label per numbered paragraph, in order — a speech split over the
    // page is not numbered twice.
    expect(drawn).toEqual(podcastLabels());
    expect(on.join('\n')).toContain('(MORE)');
    expect(on.join('\n') + '\n').toBe(readFileSync(SNAP('podcast-numbered', 'pdf.txt'), 'utf8'));
  });

  it('PDF: hiding the numbers gives the very same output as a format without them', async () => {
    const hidden = await pdfCalls(podcast, false);
    useFormattingTemplateStore.setState({ activeTemplateId: RADIO_PLAY_ID });
    const radio = await pdfCalls(podcast, true);
    expect(hidden).toEqual(radio);
  });

  it('FDX: each numbered paragraph carries its number, and the file stays well-formed', async () => {
    // A dialogue line still holding a number Final Draft gave it, as a script
    // imported but never opened can: it must not end up with two.
    const stray = JSON.parse(JSON.stringify(podcast)) ;
    const firstDialogue = stray.content.find((n) => n.type === 'dialogue');
    firstDialogue.attrs = { ...(firstDialogue.attrs ?? {}), sceneNumber: '99' };
    const out = exportFDX(stray, 'Golden', undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, { sceneNumbersVisible: true, elementNumbersVisible: true });
    const errors = [];
    const xml = new XmldomDOMParser({ onError: (level, msg) => { if (level !== 'warning') errors.push(msg); } })
      .parseFromString(out, 'text/xml');
    expect(errors).toEqual([]);
    const numbers = Array.from(xml.getElementsByTagName('Paragraph'))
      .map((p) => p.getAttribute('Number'))
      .filter((n) => !!n);
    expect(numbers).toEqual(['1', ...podcastLabels().slice(0, -2), '2', ...podcastLabels().slice(-2)]);
    expect(out).not.toContain('Number="99"');
    for (const line of out.split('\n')) expect((line.match(/ Number="/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(out).toBe(readFileSync(SNAP('podcast-numbered', 'fdx'), 'utf8'));
  });

  it('DOCX: numbered paragraphs hang their number; every other paragraph is untouched', async () => {
    await exportDocx(podcast, 'Golden', DEFAULT_PAGE_LAYOUT);
    const offXml = await docxXmlFromSaved();
    await exportDocx(podcast, 'Golden', DEFAULT_PAGE_LAYOUT, { elementNumbersVisible: true, sceneNumbersVisible: true });
    const onXml = await docxXmlFromSaved();
    const paras = (xml) => xml.split('<w:p>').slice(1);
    const on = paras(onXml);
    const off = paras(offXml);
    expect(on).toHaveLength(off.length);
    const numbered = on.filter((p) => p.includes('w:hanging='));
    // Dialogue numbering includes both speeches in the side-by-side table.
    expect(numbered).toHaveLength(podcastLabels().length);
    on.forEach((p, k) => { if (!p.includes('w:hanging=')) expect(p).toBe(off[k]); });
    expect(onXml).toBe(readFileSync(SNAP('podcast-numbered', 'docx.xml'), 'utf8'));
  });

  it('reads the rules from the active format', () => {
    expect(Object.keys(getElementNumberingRules()).sort()).toEqual(['dialogue', 'musicCue', 'soundEffect']);
    useFormattingTemplateStore.setState({ activeTemplateId: RADIO_PLAY_ID });
    expect(getElementNumberingRules()).toEqual({});
  });
});

// ── Comic book: inline page and panel numbers ───────────────────────────
//
// A format whose numbers are part of the line (PAGE ONE, PANEL 3) prints them
// as text at the start of the line in PDF, Word and an exported Final Draft
// file, and keeps margin numbers for the lettering beside them.

const { COMIC_ID, COMIC_PAGE, COMIC_PANEL, COMIC_CAPTION } = await import("../stores/templates/comicTemplate.js");

const emptyCustom = (id, label) =>
  ({ type: 'customElement', attrs: { customTypeId: id, customLabel: label } });

const comic = doc(
  custom(COMIC_PAGE, 'Page', '(TWO PANELS)'),
  emptyCustom(COMIC_PANEL, 'Panel'),
  block('action', 'Wide on the lighthouse. Night.'),
  custom(COMIC_CAPTION, 'Caption', 'CAPTION: The northern coast.'),
  ...speech('MARA', 'Twenty years.'),
  emptyCustom(COMIC_PANEL, 'Panel'),
  ...speech('MARA (WHISPER)', 'Until tonight.'),
  emptyCustom(COMIC_PAGE, 'Page'),
  emptyCustom(COMIC_PANEL, 'Panel'),
  ...speech('KEEPER', 'Run.'),
);

/** The text drawn on the PDF, in order, with each new sheet as `--page--`. */
function drawnText(cs) {
  return cs
    .filter((c) => c.startsWith('text(') || c.startsWith('addPage'))
    .map((c) => (c.startsWith('addPage')
      ? '--page--'
      : JSON.parse(/^text\(("(?:[^"\\]|\\.)*")/.exec(c)?.[1] ?? 'null') ));
}

describe('golden export: comic book, numbering on', () => {
  beforeEach(() => {
    useFormattingTemplateStore.setState({ activeTemplateId: COMIC_ID });
  });

  it('PDF: pages and panels print as their own lines, every comic page on a new sheet', async () => {
    const out = await pdfCalls(comic, true);
    const text = drawnText(out);
    expect(text).toEqual(expect.arrayContaining(['PAGE ONE (TWO PANELS)', 'PANEL 1', 'PANEL 2', 'PAGE TWO']));
    // Lettering numbers in the margin, starting again on the second page.
    expect(text.filter((t) => /^\d+$/.test(t))).toEqual(['1', '2', '3', '1']);
    // PAGE TWO opens a fresh sheet.
    expect(text[text.indexOf('PAGE TWO') - 1]).toBe('--page--');
    expect(out.join('\n') + '\n').toBe(readFileSync(SNAP('comic-numbered', 'pdf.txt'), 'utf8'));
  });

  it('PDF: with numbers hidden the headings print as written, unnumbered', async () => {
    const text = drawnText(await pdfCalls(comic, false));
    expect(text).toContain('(TWO PANELS)');
    expect(text.some((t) => /PAGE ONE|PANEL \d/.test(t))).toBe(false);
  });

  it('FDX: the headings carry their number as text; lettering is each paragraph\'s Number', async () => {
    const out = exportFDX(comic, 'Golden', undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, { sceneNumbersVisible: true, elementNumbersVisible: true });
    const errors = [];
    const xml = new XmldomDOMParser({ onError: (level, msg) => { if (level !== 'warning') errors.push(msg); } })
      .parseFromString(out, 'text/xml');
    expect(errors).toEqual([]);
    const paragraphs = Array.from(xml.getElementsByTagName('Paragraph'));
    expect(paragraphs.map((p) => p.textContent?.trim()))
      .toEqual(expect.arrayContaining(['PAGE ONE (TWO PANELS)', 'PANEL 1', 'PANEL 2', 'PAGE TWO']));
    expect(paragraphs.map((p) => p.getAttribute('Number')).filter((n) => !!n)).toEqual(['1', '2', '3', '1']);
    expect(out).toBe(readFileSync(SNAP('comic-numbered', 'fdx'), 'utf8'));
  });

  it('DOCX: the headings carry their number as text; lettering hangs in the margin', async () => {
    await exportDocx(comic, 'Golden', DEFAULT_PAGE_LAYOUT, { elementNumbersVisible: true, sceneNumbersVisible: true });
    const xml = await docxXmlFromSaved();
    for (const t of ['PAGE ONE (TWO PANELS)', 'PANEL 1', 'PANEL 2', 'PAGE TWO']) expect(xml).toContain(t);
    expect(xml.split('<w:p>').slice(1).filter((p) => p.includes('w:hanging='))).toHaveLength(4);
    expect(xml).toBe(readFileSync(SNAP('comic-numbered', 'docx.xml'), 'utf8'));
  });

  it('Fountain: written as the podcast format is, without numbers', () => {
    const out = exportFountain(comic, { sceneNumbersVisible: true });
    expect(out).toContain('(TWO PANELS)');
    expect(out).toContain('CAPTION: The northern coast.');
    expect(out).not.toMatch(/PAGE ONE|PANEL \d/);
  });
});

async function docxXmlFromSaved() {
  const bytes = saved.buf;
  if (!bytes) throw new Error('exportDocx wrote nothing');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('docx has no word/document.xml');
  return xml.replace(/></g, '>\n<');
}
