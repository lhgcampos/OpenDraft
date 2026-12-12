import {


  effectiveNotePlacement,
  generalNoteWillPrint,
  noteWillPrint,
  resolveFootnotes,

} from '../stores/editorStore.js';
import {
  markerWidthUpperBound,
  noteEntryLabel,
  noteMarkerText,

} from './noteNumbering.js';
import { parseNoteContent, noteBlockText, } from './noteContent.js';
import { getTextLines } from './wrapText.js';

/** The mark that anchors a script note to its text. */
const NOTE_MARK = 'scriptNote';

/** A blank line plus the separator rule above the footnote block. */
export const FOOTNOTE_SEPARATOR_LINES = 2;

/** Height of an unmeasured image, mirroring `screenplayImage`'s own default. */
export const FOOTNOTE_IMAGE_LINES = 8;

/** Lines of heading above the first endnote page: "NOTES" plus two blank. */
export const ENDNOTE_HEADING_LINES = 3;

/**
 * Most of a page that footnotes may take. Word has no such cap and will happily
 * push every line of script off the page; this keeps a page readable and, more
 * importantly, keeps termination from depending on the `lineCount > 0` guard in
 * `computeBreaks` alone. Anything over the cap continues on the next page,
 * which is what Word does with a long footnote too.
 */
export const MAX_FOOTNOTE_FRACTION = 0.5;

/** Characters per line for footnote text: the full action measure. */
export const FOOTNOTE_CPL = 62;

/** One printing note's anchor in the script. */


function isPmNode(doc) {
  const d = doc ;
  return !!d && typeof d.forEach === 'function' && typeof d.type?.name === 'string';
}

/** Note ids carried by an inline child's marks, if any. */
function markNoteIds(marks) {
  if (!marks) return [];
  const out = [];
  for (const m of marks) {
    const name = typeof m.type === 'string' ? m.type : (m.type )?.name;
    if (name !== NOTE_MARK) continue;
    const id = m.attrs?.noteId;
    if (typeof id === 'string' && id) out.push(id);
  }
  return out;
}

/**
 * Walk one block's inline children, recording where each note's marked range
 * ends. Offsets are in the same coordinate system as `jsonBlockText` and
 * ProseMirror's `textContent` — a hard break counts as one character — so they
 * line up with what `getTextLines` and `wordWrapRuns` measure.
 */
function scanInline(
  children,
  wanted,
) {
  const ends = new Map();
  let pos = 0;
  for (const child of children) {
    const typeName = typeof child.type === 'string' ? child.type : (child.type )?.name;
    if (typeName === 'hardBreak') { pos += 1; continue; }
    const text = typeof child.text === 'string' ? child.text : '';
    const next = pos + text.length;
    for (const id of markNoteIds(child.marks)) {
      // The last run carrying the mark wins, so the marker lands after the
      // whole annotated phrase rather than after its first styled fragment.
      if (wanted.has(id)) ends.set(id, next);
    }
    pos = next;
  }
  return [...ends.entries()]
    .map(([noteId, charOffset]) => ({ noteId, charOffset }))
    .sort((a, b) => a.charOffset - b.charOffset);
}

function scanDoc(doc, wanted) {
  const out = new Map();
  const record = (index, hits) => {
    if (hits.length) out.set(index, hits);
  };

  if (isPmNode(doc)) {
    let index = 0;
    doc.forEach((block) => {
      const children = [];
      block.forEach((child) => {
        children.push({
          type: child.type,
          text: child.isText ? child.text ?? '' : undefined,
          marks: child.marks ,
        });
      });
      record(index, scanInline(children, wanted));
      index++;
    });
    return out;
  }

  const content = Array.isArray(doc.content) ? doc.content : [];
  content.forEach((block, index) => {
    const children = Array.isArray(block.content) ? block.content : [];
    record(index, scanInline(children , wanted));
  });
  return out;
}

// ── Measuring ───────────────────────────────────────────────────────────────

/**
 * Height of one entry in 12pt lines.
 *
 * The label opens the first line, so it is counted against that line's wrap.
 * Images are counted by their measured height when one is known and by
 * `FOOTNOTE_IMAGE_LINES` until then — the same guess `screenplayImage` makes.
 */
export function footnoteEntryLines(
  blocks,
  labelWidth,
  imageLines,
  cpl,
) {
  let lines = 0;
  let imageCount = 0;
  let first = true;
  for (const block of blocks) {
    if (block.kind === 'image') { imageCount++; continue; }
    const text = noteBlockText(block);
    lines += getTextLines(first ? ' '.repeat(labelWidth + 1) + text : text, cpl);
    first = false;
  }
  // A note that is nothing but pictures still needs a line to carry its number.
  if (first) lines += 1;
  if (imageCount > 0) {
    lines += imageLines !== undefined && Number.isFinite(imageLines)
      ? Math.max(1, Math.round(imageLines))
      : imageCount * FOOTNOTE_IMAGE_LINES;
  }
  return lines;
}

/** Total height of a footnote block: the separator plus every entry. */
export function footnoteBlockLines(entries) {
  if (entries.length === 0) return 0;
  return FOOTNOTE_SEPARATOR_LINES + entries.reduce((n, e) => n + e.lines, 0);
}

/** The most a page will give up to footnotes. Never the whole page. */
export function footnoteCap(linesPerPage) {
  return Math.max(1, Math.floor(linesPerPage * MAX_FOOTNOTE_FRACTION));
}

// ── Building the plan ───────────────────────────────────────────────────────

/**
 * Everything the editor and the exporters need about printing notes, or `null`
 * when there is nothing to do.
 *
 * Returning `null` — rather than an empty plan — is deliberate: every consumer
 * opens with `if (!plan)` and takes exactly the code path it took before this
 * feature existed. That is what makes "with the option off, nothing changes"
 * a property of the structure rather than a promise.
 */
export function buildFootnotePlan(
  doc,
  layout,
  notes,
  ctx,
  generalNotes = [],
) {
  const settings = resolveFootnotes(layout);
  if (!settings.enabled) return null;

  const printingGeneral = generalNotes.filter(generalNoteWillPrint);

  const printing = new Map();
  for (const n of notes ?? []) if (noteWillPrint(n)) printing.set(n.id, n);

  // Anchors are only worth looking for when there is something anchored.
  const hits = doc && printing.size > 0
    ? scanDoc(doc, new Set(printing.keys()))
    : new Map();

  // Nothing to print either way: return null so every consumer takes the path
  // it took before this feature existed.
  if (hits.size === 0 && printingGeneral.length === 0) return null;

  // Document order, and only the first anchor of a note counts: a note pinned
  // to two phrases is still one reference, as it is in Word.
  const seen = new Set();
  const ordered = [];
  for (const srcIndex of [...hits.keys()].sort((a, b) => a - b)) {
    for (const hit of hits.get(srcIndex)) {
      if (seen.has(hit.noteId)) continue;
      seen.add(hit.noteId);
      ordered.push({ noteId: hit.noteId, srcIndex, charOffset: hit.charOffset });
    }
  }
  if (ordered.length === 0 && printingGeneral.length === 0) return null;

  // General notes continue the same sequence after the anchored ones, so the
  // script has one run of numbers rather than two competing ones.
  const total = ordered.length + printingGeneral.length;
  const markerWidth = markerWidthUpperBound(
    settings.startAt, total, settings.numberFormat, settings.markerStyle,
  );
  const labelWidth = markerWidthUpperBound(
    settings.startAt, total, settings.numberFormat, 'superscript',
  );
  const markerCells = settings.markerStyle === 'superscript' ? 0 : markerWidth;

  const refs = [];
  /** Anchored notes that take room at the foot of their page. */
  const entries = [];
  /** Anchored notes sent to the end of the script instead. */
  const anchoredEndnotes = [];
  /** The ids that cost a page something — the reserve is built from these. */
  const footAnchored = new Set();
  const entryById = new Map();
  const refsByNode = new Map();

  ordered.forEach((o, i) => {
    const note = printing.get(o.noteId);
    const number = settings.startAt + i;
    const ref = {
      noteId: o.noteId,
      srcIndex: o.srcIndex,
      charOffset: o.charOffset,
      number,
      label: noteMarkerText(number, settings.numberFormat, settings.markerStyle),
    };
    refs.push(ref);
    const list = refsByNode.get(o.srcIndex);
    if (list) list.push(ref); else refsByNode.set(o.srcIndex, [ref]);

    const blocks = parseNoteContent(note.content, ctx);
    const entry = {
      noteId: o.noteId,
      number,
      entryLabel: noteEntryLabel(number, settings.numberFormat),
      blocks,
      lines: footnoteEntryLines(blocks, labelWidth, note.printImageLines, FOOTNOTE_CPL),
    };
    // One sequence in document order whichever way each note goes, so the
    // numbers a reader meets in the script run 1, 2, 3 without a gap — two
    // independent sequences sharing one number format would show two "1"s.
    if (effectiveNotePlacement(note, settings) === 'endnote') {
      anchoredEndnotes.push(entry);
    } else {
      entries.push(entry);
      footAnchored.add(o.noteId);
    }
    entryById.set(o.noteId, entry);
  });

  // General notes: no anchor, no marker, no page of their own — they are
  // numbered after the anchored ones and collect at the end of the script.
  const generalEntries = printingGeneral.map((note, i) => {
    const number = settings.startAt + ordered.length + i;
    const blocks = parseNoteContent(note.content, ctx);
    const entry = {
      noteId: note.id,
      number,
      entryLabel: noteEntryLabel(number, settings.numberFormat),
      blocks,
      lines: footnoteEntryLines(blocks, labelWidth, note.printImageLines, FOOTNOTE_CPL)
        + (note.title.trim() ? 1 : 0),
      title: note.title.trim() || undefined,
      isGeneral: true,
    };
    entryById.set(note.id, entry);
    return entry;
  });

  // What reaches the sheets at the end: any anchored note sent there, then the
  // general ones, which have nowhere else they could go.
  const endnoteEntries = [...anchoredEndnotes, ...generalEntries];

  // Only the page-foot notes are counted against a page's room.
  const nodeNotes = new Map();
  for (const [srcIndex, list] of refsByNode) {
    const ids = list.map((r) => r.noteId).filter((id) => footAnchored.has(id));
    if (ids.length > 0) nodeNotes.set(srcIndex, ids);
  }

  const rawReserve = (carry, noteIds) => {
    let sum = 0;
    for (const id of noteIds) sum += entryById.get(id)?.lines ?? 0;
    const content = Math.max(0, carry) + sum;
    // The separator is drawn on every page that carries anything, a continued
    // note included — so it is charged for on every one of them.
    return content > 0 ? FOOTNOTE_SEPARATOR_LINES + content : 0;
  };

  return {
    settings,
    refs,
    refsByNode,
    entries,
    generalEntries,
    anchoredEndnotes,
    endnoteEntries,
    footnoteIds: footAnchored,
    entryById,
    markerWidth,
    markerCells,

    notesForNodes(from, to) {
      let out = null;
      for (let i = from; i <= to; i++) {
        const ids = nodeNotes.get(i);
        if (!ids) continue;
        if (!out) out = [];
        out.push(...ids);
      }
      return out ?? EMPTY_IDS;
    },

    reserveLines(carry, noteIds, linesPerPage) {
      // Deliberately NOT gated on the document's own Location: a note can be
      // sent to the foot of its page against it, and only the ids that actually
      // go there ever reach this — `notesForNodes` filters them. Gating here as
      // well meant such a note reserved nothing and drew over the script.
      const raw = rawReserve(carry, noteIds);
      if (raw === 0) return 0;
      return Math.min(raw, footnoteCap(linesPerPage));
    },

    overflowLines(carry, noteIds, linesPerPage) {
      const raw = rawReserve(carry, noteIds);
      return Math.max(0, raw - footnoteCap(linesPerPage));
    },

    textWithMarkers(srcIndex, text) {
      if (markerCells === 0) return text;
      const list = refsByNode.get(srcIndex);
      if (!list || list.length === 0) return text;
      // Right to left, so an earlier splice cannot move a later offset.
      let out = text;
      for (const ref of [...list].sort((a, b) => b.charOffset - a.charOffset)) {
        const at = Math.min(Math.max(0, ref.charOffset), out.length);
        out = out.slice(0, at) + PLACEHOLDER.repeat(markerCells) + out.slice(at);
      }
      return out;
    },
  };
}

/** Stands in for a marker while counting lines; never rendered. */
const PLACEHOLDER = '•';

const EMPTY_IDS = [];

// ── Endnotes ────────────────────────────────────────────────────────────────

/**
 * One note's share of a page — a whole note, or as much of one as fits.
 *
 * A footnote longer than the room its page can give up is not dropped and does
 * not overflow into the script: what fits is drawn, and the remainder continues
 * at the foot of the next page, which is what Word does with a long footnote.
 */


/**
 * Fit a page's footnotes into the room a page can give up.
 *
 * Anything left over becomes the next page's problem rather than spilling over
 * the script — the single rule that keeps a long footnote from wrecking the
 * page. Shared by the paginator and the PDF exporter so the two cannot draw
 * different amounts.
 */
export function packFootnotePage(
  carried,
  arriving,
  linesPerPage,
) {
  const queue = [
    ...carried,
    ...arriving.map((e) => ({ noteId: e.noteId, fromLine: 0, lines: e.lines, isStart: true })),
  ];
  const content = queue.reduce((n, q) => n + q.lines, 0);
  if (content === 0) return { reserve: 0, slices: [], pending: [] };

  const reserve = Math.min(FOOTNOTE_SEPARATOR_LINES + content, footnoteCap(linesPerPage));
  const drawable = Math.max(0, reserve - FOOTNOTE_SEPARATOR_LINES);

  const slices = [];
  const pending = [];
  let used = 0;
  for (const q of queue) {
    const room = drawable - used;
    if (room <= 0) { pending.push(q); continue; }
    const take = Math.min(room, q.lines);
    slices.push({ noteId: q.noteId, fromLine: q.fromLine, lines: take, isStart: q.isStart });
    used += take;
    if (take < q.lines) {
      pending.push({
        noteId: q.noteId, fromLine: q.fromLine + take, lines: q.lines - take, isStart: false,
      });
    }
  }
  return { reserve, slices, pending };
}

export function buildEndnotePages(
  entries,
  linesPerPage,
  /**
   * Footnote text that ran out of script to continue on. A note longer than
   * the pages left below it finishes here rather than being cut off — the
   * alternative is content that silently never prints.
   */
  carried = [],
) {
  if ((entries.length === 0 && carried.length === 0) || linesPerPage <= 0) return [];

  const pages = [];
  let page = { hasHeading: true, slices: [] };
  let used = ENDNOTE_HEADING_LINES;

  const nextPage = () => {
    pages.push(page);
    page = { hasHeading: false, slices: [] };
    used = 0;
  };

  for (const slice of carried) {
    let placed = 0;
    while (placed < slice.lines) {
      const room = linesPerPage - used;
      if (room <= 0) { nextPage(); continue; }
      const take = Math.min(room, slice.lines - placed);
      page.slices.push({
        noteId: slice.noteId,
        fromLine: slice.fromLine + placed,
        lines: take,
        isStart: false,
      });
      placed += take;
      used += take;
      if (placed < slice.lines) nextPage();
    }
  }

  for (const entry of entries) {
    let placed = 0;
    while (placed < entry.lines) {
      const room = linesPerPage - used;
      if (room <= 0) { nextPage(); continue; }
      const take = Math.min(room, entry.lines - placed);
      page.slices.push({
        noteId: entry.noteId,
        fromLine: placed,
        lines: take,
        isStart: placed === 0,
      });
      placed += take;
      used += take;
      if (placed < entry.lines) nextPage();
    }
  }
  pages.push(page);
  return pages.filter((p) => p.hasHeading || p.slices.length > 0);
}

/**
 * A cheap value that changes exactly when the plan would lay out differently.
 *
 * The plan is rebuilt on a short debounce as the writer types, so its object
 * identity churns even when nothing about the page has changed. Repaginating on
 * identity would dispatch a transaction every debounce tick; repaginating on
 * this only does so when a marker, an anchor or a note's height actually moved.
 */
export function footnotePlanSignature(plan) {
  if (!plan) return '';
  const s = plan.settings;
  return [
    s.placement, s.markerStyle, s.numberFormat, s.numbering, s.startAt,
    plan.markerCells,
    plan.refs.map((r) => `${r.srcIndex}:${r.charOffset}:${r.label}`).join(','),
    // Page-foot notes by height, since that is what they cost a page...
    plan.entries.map((e) => `${e.noteId}:${e.lines}`).join(','),
    // ...and everything bound for the end, which decides how many sheets get
    // added. Leaving these out meant adding a general note changed nothing
    // until the writer's next keystroke.
    plan.endnoteEntries.map((e) => `${e.noteId}:${e.lines}`).join(','),
  ].join('|');
}

/** The minimum a run needs for a marker to be attached to it. */


/**
 * Put the reference markers into a block's runs, ready to draw.
 *
 * The two marker styles are handled differently, and deliberately:
 *
 *   - **Superscript** rides beside the text in `marker`, because it advances
 *     the cursor by nothing — it overhangs into the following space, exactly as
 *     the editor's decoration does. The editor cannot see a decoration in
 *     `node.textContent`, so a superscript that consumed cells here would make
 *     the PDF wrap differently from the page on screen.
 *   - **Bracketed** is ordinary text and is spliced into the run itself, padded
 *     to the same width the editor reserved for it, so both count the same
 *     cells and wrap in the same place.
 */
export function applyFootnoteMarkers(
  runs,
  refs,
  style,
  markerWidth,
) {
  if (refs.length === 0) return runs ;
  const sorted = [...refs].sort((a, b) => a.charOffset - b.charOffset);

  const out = [];
  let pos = 0;
  let ri = 0;

  for (const run of runs) {
    if (run.isBreak) { out.push(run); pos += 1; continue; }

    const len = run.text.length;
    const cuts = [];
    while (ri < sorted.length && sorted[ri].charOffset > pos && sorted[ri].charOffset <= pos + len) {
      cuts.push(sorted[ri]);
      ri++;
    }
    if (cuts.length === 0) { out.push(run); pos += len; continue; }

    let cursor = 0;
    for (const ref of cuts) {
      const at = ref.charOffset - pos;
      const head = run.text.slice(cursor, at);
      if (style === 'bracketed') {
        out.push({ ...run, text: head + ref.label.padEnd(markerWidth, ' ') });
      } else {
        // An empty head is fine: the wrapper hangs the marker on the word
        // before it, which is the phrase the reference belongs to.
        out.push({ ...run, text: head, marker: ref.label });
      }
      cursor = at;
    }
    const tail = run.text.slice(cursor);
    if (tail.length > 0) out.push({ ...run, text: tail });
    pos += len;
  }

  return out;
}
