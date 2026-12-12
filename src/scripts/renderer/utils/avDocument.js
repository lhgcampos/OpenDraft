import { jsonBlockText } from './nodeText.js';
import {
  computeRowTimings, totalRuntimeSeconds, formatTimecode, nextTimingOffset,

} from '../editor/avTiming.js';

/** Which columns an AV body shows, mirrored from the schema's stored attrs. */


export const AV_DEFAULT_HEADERS = {
  cue: 'Shot / Time',
  video: 'Video',
  audio: 'Audio',
  image: 'Storyboard',
};

/** One AV row, flattened for export. */


/**
 * How a paragraph inside an AV cell is set, by element id.
 *
 * One map, shared by the PDF and the DOCX table writers, so the two cannot
 * disagree about what a line looks like on the page. The four AV types are
 * here because they always were; the screenplay elements are here because a
 * cell now holds them when the template allows it, and a Character line that
 * exported as ordinary narration would lose the only thing that marked it.
 *
 * Deliberately NOT read from the active template: an export has to be
 * reproducible from the document, and the template of the day is not part of
 * it. These are the conventions of the format, not a preference.
 */
export const AV_CELL_PARA_STYLE

 = {
  avShot: { upper: true, bold: true },
  avDirection: { italic: true },
  // A super reads as small caps on screen; uppercased in the PDF, whose
  // monospace face has no small-caps variant, or it reads as narration.
  avGraphic: { upper: true, smallCaps: true },
  sceneHeading: { upper: true, bold: true },
  character: { upper: true, bold: true },
  transition: { upper: true },
  shot: { upper: true },
  parenthetical: { italic: true },
  lyrics: { italic: true },
};

/** The style for one cell paragraph — never undefined, so callers can read
 *  the flags straight off it. */
export function avParaStyle(type)

 {
  const s = (type && AV_CELL_PARA_STYLE[type]) || {};
  return {
    upper: s.upper === true,
    bold: s.bold === true,
    italic: s.italic === true,
    smallCaps: s.smallCaps === true,
  };
}

/** Text of one AV cell: its paragraphs joined by newlines, hard breaks intact. */
function cellText(cell) {
  if (!cell || !Array.isArray(cell.content)) return '';
  const parts = [];
  for (const para of cell.content) {
    // jsonBlockText handles hardBreak; anything without inline content is ''.
    parts.push(jsonBlockText(para));
  }
  // Trailing blank paragraphs are noise in a spreadsheet cell.
  while (parts.length && parts[parts.length - 1].trim() === '') parts.pop();
  return parts.join('\n');
}

/** Read a body's column config defensively — older documents have no attrs. */
function readColumns(attrs) {
  const a = (attrs || {}) ;
  const c = a.columns || {};
  return {
    cue: typeof c.cue === 'boolean' ? c.cue : true,
    image: typeof c.image === 'boolean' ? c.image : false,
  };
}

function readHeaders(attrs) {
  const a = (attrs || {}) ;
  const h = a.headers || {};
  const pick = (v, fallback) =>
    typeof v === 'string' && v.trim() !== '' ? v.trim() : fallback;
  return {
    cue: pick(h.cue, AV_DEFAULT_HEADERS.cue),
    video: pick(h.video, AV_DEFAULT_HEADERS.video),
    audio: pick(h.audio, AV_DEFAULT_HEADERS.audio),
    image: pick(h.image, AV_DEFAULT_HEADERS.image),
  };
}

/** The full asset reference an `avImage` node carries, with every field
 *  defaulted so callers never have to test for `undefined`. */
function readFrameAttrs(node) {
  const a = (node.attrs || {})


  return {
    src: a.src ?? null,
    alt: a.alt ?? null,
    assetId: a.assetId ?? null,
    projectId: a.projectId ?? null,
    scratchId: a.scratchId ?? null,
    filename: a.filename ?? null,
    aspect: a.aspect || '16:9',
  };
}

/**
 * Turn one `avBlock` JSON node into an export-ready body.
 *
 * `offset` is where the shot numbering and the running clock stood when this
 * body began — see `computeRowTimings`. Omitted, a body numbers from 1 and
 * starts at 0:00, which is what a caller reading a single body in isolation
 * wants; `extractAvBodies` threads the real offsets through so a spreadsheet
 * and the on-screen document agree.
 */
export function readAvBlock(block, offset = {}) {
  const columns = readColumns(block?.attrs);
  const headers = readHeaders(block?.attrs);
  const rowNodes = Array.isArray(block?.content)
    ? block.content.filter(n => n && n.type === 'avRow')
    : [];

  // Resolve the cue column exactly as the editor does, so a spreadsheet and the
  // on-screen document agree on shot numbers and start times.
  const timingRows = rowNodes.map(r => ({
    duration: (r.attrs )?.duration ?? null,
    shot: (r.attrs )?.shot ?? null,
    start: (r.attrs )?.start ?? null,
  }));
  const timings = computeRowTimings(timingRows, 'auto', offset);

  const rows = rowNodes.map((row, i) => {
    const cells = Array.isArray(row.content) ? row.content : [];
    const video = cells.find(c => c?.type === 'avCell' && (c.attrs )?.side !== 'audio');
    const audio = cells.find(c => c?.type === 'avCell' && (c.attrs )?.side === 'audio');
    const imageNode = cells.find(c => c?.type === 'avImage');
    const t = timings[i];

    return {
      shot: t?.shot ?? `${(offset.startIndex ?? 0) + i + 1}.`,
      start: t?.start ?? '',
      duration: t?.duration ?? '',
      durationSeconds: t?.durationSeconds ?? 0,
      video: cellText(video),
      audio: cellText(audio),
      image: imageNode ? readFrameAttrs(imageNode) : null,
    };
  });

  const totalSeconds = totalRuntimeSeconds(
    rowNodes.map(r => ({ duration: (r.attrs )?.duration ?? null })),
  );

  return {
    columns,
    headers,
    rows,
    totalSeconds,
    totalFormatted: formatTimecode(totalSeconds),
    nextOffset: nextTimingOffset(timingRows, timings, offset),
  };
}

/**
 * Every AV body in a document, in order.
 *
 * A document can hold more than one `avBlock` (an intro paragraph or a scene
 * heading between two AV sections is legal), so exporters get a list rather
 * than one body. Shot numbers and start times run CONTINUOUSLY across them —
 * `carry` is what makes the second body start at shot 4 rather than shot 1.
 */
export function extractAvBodies(doc) {
  const out = [];
  if (!doc) return out;

  let carry = {};
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'avBlock') {
      try {
        const body = readAvBlock(node, carry);
        carry = body.nextOffset;
        out.push(body);
      } catch (err) {
        // One malformed body must not take the whole export down.
        console.warn('[av] could not read an AV body for export', err);
      }
      return; // AV bodies do not nest
    }
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };

  walk(doc);
  return out;
}

/** True when a document contains any AV body — the gate for offering the
 *  AV-specific export formats in the menu. */
export function hasAvContent(doc) {
  return extractAvBodies(doc).length > 0;
}

/**
 * A body as a rectangular grid: one header row, then one row per cue.
 *
 * Shared by the XLSX and CSV writers, and by the PDF and DOCX table builders,
 * so all four emit the same columns in the same order.
 */
export function avBodyToGrid(body, opts) {
  const includeImage = opts?.includeImage !== false && body.columns.image;
  const header = [];
  if (body.columns.cue) header.push(body.headers.cue, 'Duration');
  header.push(body.headers.video, body.headers.audio);
  if (includeImage) header.push(body.headers.image);

  const rows = body.rows.map(r => {
    const cells = [];
    if (body.columns.cue) {
      // Shot number and start read as one cell, matching the on-screen gutter.
      cells.push(r.start ? `${r.shot} ${r.start}` : r.shot, r.duration);
    }
    cells.push(r.video, r.audio);
    if (includeImage) {
      // A spreadsheet cannot hold the frame itself; name it so the row still
      // says which storyboard it refers to.
      cells.push(r.image ? (r.image.alt || r.image.filename || r.image.assetId || r.image.scratchId || r.image.src || 'frame') : '');
    }
    return cells;
  });

  return [header, ...rows];
}
