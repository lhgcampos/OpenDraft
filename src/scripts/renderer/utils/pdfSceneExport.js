import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion.js';
import { jsonBlockText } from './nodeText.js';


function headingIndices(content) {
  const headings = [];
  content.forEach((node, index) => {
    if (node.type === 'sceneHeading') headings.push(index);
  });
  return headings;
}

/** The headings of a document, in order, for anything that numbers scenes. */
export function sceneHeadings(doc) {
  return (doc.content ?? [])
    .filter((node) => node.type === 'sceneHeading')
    .map((node) => jsonBlockText(node).trim());
}

/**
 * Where each scene really starts, for slicing. An act break written directly
 * before a heading is part of that scene: it opens the act the scene belongs to,
 * so a slice that starts at the heading would leave it behind in the previous
 * scene.
 */
function sceneStarts(content, headings) {
  return headings.map((heading, index) => {
    if (index === 0) return heading;
    let start = heading;
    while (start > 0 && content[start - 1]?.type === 'newAct') start -= 1;
    return start;
  });
}

/** Mark a block so the exported page opens there. */
function withPageBreak(node) {
  return { ...node, attrs: { ...(node.attrs ?? {}), startsNewPage: true } };
}

/**
 * Keep the title-page region and the picked scenes. Picked scenes are written
 * in script order, so a hand-picked set reads as the script does rather than
 * in the order the boxes were ticked.
 */
function selectedScenesDocument(
  doc,
  picked,
  oneScenePerPage,
) {
  const content = doc.content ?? [];
  const headings = headingIndices(content);
  if (headings.length === 0) return doc;

  const region = findTitlePageRegion(content.map(node =>
    titlePageNodeInfo(node.type || 'general', jsonBlockText(node), node.attrs),
  ));
  const titleNodes = region.length > 0 ? content.slice(0, region.length) : [];

  const valid = [...new Set(picked)]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < headings.length)
    .sort((a, b) => a - b);
  // Nothing picked: export the title page only. Falling back to the whole
  // script would send scenes the writer did not choose.
  if (valid.length === 0) return { ...doc, content: titleNodes };

  const fullScript = valid.length === headings.length;
  if (fullScript && !oneScenePerPage) return doc;

  const starts = sceneStarts(content, headings);
  const body = [];
  // The matter before the first heading belongs to the opening of the script,
  // not to scene 1; keep it only when the export really starts there.
  if (valid[0] === 0) {
    body.push(...content.slice(titleNodes.length, starts[0]));
  }
  // The first scene in the file never opens a page of its own: it follows the
  // title page, which already breaks, or the opening matter it belongs with.
  // Breaking it as well left "FADE IN:" alone on a page.
  let firstScene = true;
  for (const index of valid) {
    const start = starts[index];
    // Each scene ends where the next one begins, act break included, so no
    // block is copied into two slices.
    const end = index + 1 < starts.length ? starts[index + 1] : content.length;
    for (let i = start; i < end; i++) {
      // The break goes on the block the scene opens with: a heading, or the
      // act break written before it.
      const startsPage = oneScenePerPage && !firstScene && i === start;
      body.push(startsPage ? withPageBreak(content[i]) : content[i]);
    }
    firstScene = false;
  }

  return {
    ...doc,
    content: [...titleNodes, ...body],
  };
}

export function sceneRangeDocument(doc, range) {
  const headings = headingIndices(doc.content ?? []);
  if (headings.length === 0) return doc;
  const first = Math.max(0, Math.min(range.from, headings.length - 1));
  const last = Math.max(first, Math.min(range.to, headings.length - 1));
  const picked = new Set();
  for (let index = first; index <= last; index++) picked.add(index);
  return selectedScenesDocument(doc, picked, range.oneScenePerPage);
}

export function sceneSelectionDocument(doc, selection) {
  const headings = headingIndices(doc.content ?? []);
  if (headings.length === 0) return doc;
  // Indices saved against another document are clamped to the script being
  // exported, exactly as a range is: a stale selection keeps the scenes it can
  // still name instead of exporting nothing. The dialog reads its list from the
  // same JSON, so this only matters when the document changed under it.
  const last = headings.length - 1;
  const clamped = selection.scenes
    .filter((index) => Number.isInteger(index))
    .map((index) => Math.min(last, Math.max(0, index)));
  return selectedScenesDocument(doc, new Set(clamped), selection.oneScenePerPage);
}
