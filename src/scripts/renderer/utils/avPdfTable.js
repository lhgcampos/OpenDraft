import { wrapForDrawing } from './bidi.js';
import { jsonBlockRuns } from './nodeText.js';
import { latestRevision } from '../editor/revisionColors.js';

import { avParaStyle } from './avDocument.js';

/** Vertical padding inside a cell, in points. */
const CELL_PAD_PT = 3;
/** Gap between columns, in points. */
const COL_GAP_PT = 8;
/** Rule weight under the header row. */
const RULE_WEIGHT = 0.6;

/** A styled line ready to draw: the runs plus the face flags they carry. */


/**
 * Resolve column geometry for a body.
 *
 * Widths are the relative units stored on the block; they are normalised across
 * whichever columns are switched on, so turning the storyboard column off
 * widens the remaining ones instead of leaving a gap.
 */
export function layoutAvColumns(
  body,
  widths,
  leftPt,
  contentWidthPt,
) {
  const keys = [];
  if (body.columns.cue) keys.push('cue');
  keys.push('video', 'audio');
  if (body.columns.image) keys.push('image');

  const total = keys.reduce((sum, k) => sum + (widths[k] || 1), 0) || 1;
  const gaps = COL_GAP_PT * Math.max(0, keys.length - 1);
  const usable = Math.max(contentWidthPt - gaps, 1);

  const headers = {
    cue: body.headers.cue,
    video: body.headers.video,
    audio: body.headers.audio,
    image: body.headers.image,
  };

  const out = [];
  let x = leftPt;
  for (const key of keys) {
    const widthPt = (usable * (widths[key] || 1)) / total;
    out.push({ key, xPt: x, widthPt, header: headers[key] });
    x += widthPt + COL_GAP_PT;
  }
  return out;
}

/** Characters that fit in a column, for the monospace wrap cell. */
function charsPerColumn(widthPt, charWidthPt) {
  if (!Number.isFinite(charWidthPt) || charWidthPt <= 0) return 40;
  return Math.max(4, Math.floor(widthPt / charWidthPt));
}

/** Split a cell's text into wrapped, styled lines. Paragraph breaks preserved. */
export function wrapCell(
  cellNode,
  maxChars,
) {
  if (!cellNode || !Array.isArray(cellNode.content)) return [];
  const lines = [];
  for (const para of cellNode.content) {
    const runs = jsonBlockRuns(para).map((r) => ({
      ...r,
      ...(r.revision ? { revised: true } : {}),
    }));
    // A paragraph Revision Mode flagged (a deletion, an element change) gets
    // its asterisk on its first line, as in the rest of the script.
    if (para.attrs?.revised) {
      const first = runs.find((r) => !r.isBreak && r.text.length > 0);
      if (first) {
        first.revised = true;
        first.revision = latestRevision([first.revision, String(para.attrs.revised)]) ?? undefined;
      }
    }
    // Face flags come from the shared style map, so the PDF and the DOCX agree
    // about every element a cell can hold — including the screenplay elements a
    // template admits to a column. Bold and italic ride on the runs themselves.
    const style = avParaStyle(para.type);
    const styled = (style.bold || style.italic)
      ? runs.map(r => ({ ...r, bold: r.bold || style.bold, italic: r.italic || style.italic }))
      : runs;
    const wrapped = wrapForDrawing(styled, maxChars, style.upper);
    if (wrapped.length === 0) lines.push([]);
    else lines.push(...wrapped);
  }
  // Trailing blank paragraphs just pad the row.
  while (lines.length && lines[lines.length - 1].every(r => !r.text)) lines.pop();
  return lines;
}

/** Plain text of a wrapped line, for measuring. */
function lineText(line) {
  return line.map(r => r.text || '').join('');
}

/** Everything the caller must supply for the table to draw itself. */


/**
 * Stable lookup key for a storyboard frame.
 *
 * A frame may be stored as an asset id with no src, or as a bare src, so both
 * the preload pass and the draw pass have to agree on one key or every frame
 * silently renders as an empty slot.
 */
export function avFrameKey(
  image,
) {
  if (!image) return '';
  return image.assetId || image.scratchId || image.src || '';
}

/** Height a storyboard frame occupies in its column. */
function frameHeightPt(widthPt, aspect) {
  const [w, h] = String(aspect || '16:9').split(':');
  const nw = Number(w);
  const nh = Number(h);
  if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw <= 0 || nh <= 0) return widthPt * 0.5625;
  return widthPt * (nh / nw);
}

/**
 * Draw the header row at the current Y and advance past it.
 *
 * Each label is wrapped into its own column, the same way the cells beneath it
 * are. Drawn as one unwrapped line it simply overflowed: the default cue column
 * is 0.5 units against video and audio's 2, which is narrower than the word
 * "Shot / Time" it carries, so the cue header printed straight over the video
 * header and the two came out as one unreadable smear of overlapping glyphs.
 *
 * Labels sit on the rule rather than hanging from the top, so a two-line header
 * beside one-line headers still lines up where the eye expects the column to
 * begin.
 */
function drawHeader(ctx, columns) {
  const y = ctx.getY();

  const wrapped = columns.map(col =>
    wrapForDrawing(
      [{ text: col.header, bold: true } ],
      charsPerColumn(col.widthPt, ctx.charWidthPt),
      false,
    ),
  );
  const lineCount = Math.max(1, ...wrapped.map(w => w.length));

  wrapped.forEach((lines, i) => {
    // Bottom-aligned: shorter labels start further down so every one of them
    // ends on the last line.
    let lineY = y + (lineCount - lines.length) * ctx.lineHeightPt;
    for (const line of lines) {
      lineY += ctx.lineHeightPt;
      ctx.drawLine(line, columns[i].xPt, lineY);
    }
  });

  const ruleY = y + lineCount * ctx.lineHeightPt + 3;
  ctx.pdf.setLineWidth(RULE_WEIGHT);
  ctx.pdf.line(ctx.leftPt, ruleY, ctx.leftPt + ctx.contentWidthPt, ruleY);
  ctx.setY(ruleY + CELL_PAD_PT);
}

/**
 * Draw one AV body, paginating between rows.
 *
 * `repeatHeaders` controls whether the header row is redrawn after a page
 * break; an AV script read on set is scrolled through page by page, and losing
 * the column labels halfway is the same problem a frozen header row solves in
 * the spreadsheet export.
 */
export function drawAvBody(
  ctx,
  body,
  rowNodes,
  opts


,
) {
  const columns = layoutAvColumns(body, opts.widths, ctx.leftPt, ctx.contentWidthPt);
  if (!columns.length) return;

  const bottomLimit = ctx.pageHeightPt - ctx.bottomMarginPt;

  drawHeader(ctx, columns);

  body.rows.forEach((row, index) => {
    const nodes = rowNodes[index] || { video: null, audio: null, image: null };

    // Wrap every column first so the row's height is known before deciding
    // whether it fits — that decision is what keeps a shot whole.
    const cellLines = new Map();
    let imageHeight = 0;

    for (const col of columns) {
      const chars = charsPerColumn(col.widthPt, ctx.charWidthPt);
      if (col.key === 'cue') {
        const parts = [[{ text: row.shot, bold: true } ]];
        if (row.start) parts.push([{ text: row.start } ]);
        if (row.duration) parts.push([{ text: `(${row.duration})` } ]);
        cellLines.set('cue', parts);
      } else if (col.key === 'video') {
        cellLines.set('video', wrapCell(nodes.video, chars));
      } else if (col.key === 'audio') {
        cellLines.set('audio', wrapCell(nodes.audio, chars));
      } else if (col.key === 'image') {
        cellLines.set('image', []);
        if (row.image) imageHeight = frameHeightPt(col.widthPt, row.image.aspect);
      }
    }

    const textHeight = Math.max(
      ...columns.map(c => (cellLines.get(c.key)?.length || 0) * ctx.lineHeightPt),
      0,
    );
    const rowHeight = Math.max(textHeight, imageHeight) + CELL_PAD_PT * 2;

    // Page break between rows. A row taller than a whole page cannot be moved
    // anywhere, so it is drawn where it stands rather than looping.
    const fitsOnAPage = rowHeight <= bottomLimit - ctx.topMarginPt;
    if (ctx.getY() + rowHeight > bottomLimit && fitsOnAPage) {
      ctx.newPage();
      if (opts.repeatHeaders) drawHeader(ctx, columns);
    }

    const rowTop = ctx.getY();
    for (const col of columns) {
      const lines = cellLines.get(col.key) || [];
      let y = rowTop;
      for (const line of lines) {
        y += ctx.lineHeightPt;
        if (lineText(line).length === 0) continue;
        ctx.drawLine(line, col.xPt, y);
      }
      if (col.key === 'image' && row.image) {
        const loaded = ctx.images?.get(avFrameKey(row.image));
        const hPt = frameHeightPt(col.widthPt, row.image.aspect);
        if (loaded) {
          try {
            ctx.pdf.addImage(loaded.dataUrl, col.xPt, rowTop + CELL_PAD_PT, col.widthPt, hPt);
          } catch {
            // A frame that will not decode must not take the export down; the
            // outline below still shows where it belongs.
            ctx.pdf.setLineWidth(0.4);
            ctx.pdf.rect(col.xPt, rowTop + CELL_PAD_PT, col.widthPt, hPt);
          }
        } else {
          // Empty or unresolved frame — draw the slot, which is meaningful in
          // an AV document: it is where art is still to come.
          ctx.pdf.setLineWidth(0.4);
          ctx.pdf.rect(col.xPt, rowTop + CELL_PAD_PT, col.widthPt, hPt);
        }
      }
    }

    ctx.setY(rowTop + rowHeight);
  });

  if (opts.showTotal !== false && body.totalSeconds > 0) {
    const y = ctx.getY() + ctx.lineHeightPt;
    ctx.drawLine(
      [{ text: `Total runtime: ${body.totalFormatted}`, bold: true } ],
      ctx.leftPt,
      y,
    );
    ctx.setY(y + CELL_PAD_PT);
  }
}

/** Collect the cell nodes for each row of an `avBlock`, matched to its rows. */
export function avRowNodes(block) {
  const rows = Array.isArray(block?.content) ? block.content.filter(n => n?.type === 'avRow') : [];
  return rows.map(row => {
    const cells = Array.isArray(row.content) ? row.content : [];
    return {
      video: cells.find(c => c?.type === 'avCell' && (c.attrs )?.side !== 'audio') || null,
      audio: cells.find(c => c?.type === 'avCell' && (c.attrs )?.side === 'audio') || null,
      image: cells.find(c => c?.type === 'avImage') || null,
    };
  });
}
