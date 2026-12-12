import { latestRevision } from '../editor/revisionColors.js';

const PTS_PER_INCH = 72;

export function revisionMarkXPt(pageWidthPt) {
  return Math.min(7.85 * PTS_PER_INCH, pageWidthPt - 0.4 * PTS_PER_INCH);
}

export function lineHasRevision(line) {
  return line.some((run) => run.revised === true);
}

/**
 * The revision a line is marked for — the latest round among its runs — or
 * null for an unrevised line. A run flagged revised without a colour (built by
 * hand, or by an older caller) still marks the line: '' is returned.
 */
export function lineRevision(line) {
  if (!lineHasRevision(line)) return null;
  return latestRevision(line.map((r) => (r.revised ? r.revision : null))) ?? '';
}

/** The indices of the wrapped lines that get an asterisk. */
export function revisedLineIndices(lines) {
  return lines.flatMap((line, i) => (lineHasRevision(line) ? [i] : []));
}
