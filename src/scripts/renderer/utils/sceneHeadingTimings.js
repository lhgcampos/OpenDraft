import { docJSON } from '../hooks/useEditorTransactions.js';
import { computeSceneTiming, } from './scriptTiming.js';

/** The editor lists every heading. Only nonblank top-level headings receive a runtime. */
export function sceneHeadingTimings(doc, opts) {
  const timed = computeSceneTiming(docJSON(doc), opts).scenes;
  const rows = [];
  let index = 0;
  doc.descendants((node, _pos, parent) => {
    if (node.type.name === 'sceneHeading') {
      rows.push(parent === doc && node.textContent.trim() ? timed[index++] : undefined);
    }
    return !node.isTextblock;
  });
  return rows;
}
