import { jsonBlockText, singleLine } from './nodeText.js';
import { safeSequenceColor } from './formatAnnotations.js';


const DEFAULT_ACT_NAMES = [
  'ACT ONE', 'ACT TWO', 'ACT THREE', 'ACT FOUR', 'ACT FIVE',
  'ACT SIX', 'ACT SEVEN', 'ACT EIGHT', 'ACT NINE', 'ACT TEN',
];

export function defaultActName(actNumber) {
  if (actNumber >= 1 && actNumber <= DEFAULT_ACT_NAMES.length) {
    return DEFAULT_ACT_NAMES[actNumber - 1];
  }
  return `ACT ${actNumber}`;
}

// Hard breaks come through as newlines; callers that need a display label
// collapse them with singleLine().
const getText = jsonBlockText;

/**
 * Compute full document structure. Called on demand (not memoized here).
 * Linear scan; O(n) in number of top-level blocks.
 */
export function computeScriptStructure(doc) {
  // Track position in the linear document (approximate — we track block index,
  // since TipTap node positions are not directly available from JSON traversal).
  // The first act is implicit ("Prologue") for scenes before any explicit act.
  const acts = [];
  const sceneActMap = new Map();

  const pushImplicitAct = () => {
    acts.push({
      actNumber: 0,
      actName: 'PROLOGUE',
      customName: '',
      docPos: 0,
      sequences: [],
      orphanScenes: [],
      scenes: [],
    });
  };

  // The Section outline. `openSections` is the chain of Sections currently in
  // scope, deepest last — a new Section closes every open one at its level or
  // deeper, and a Fountain file is free to jump from `#` straight to `###`, so
  // the chain is trimmed by level rather than by counting rungs.
  const sections = [];
  const openSections = [];
  let sectionIndex = 0;

  let currentAct = null;
  let sceneIndex = 0;
  let blockPos = 0;  // approximate TipTap pos — 1 for opening of each block, + size

  // We can't recreate exact ProseMirror positions from JSON alone, but we can
  // keep a running counter that approximates block order, which is enough for
  // "first scene in Act 2" navigation when combined with sceneIndex.
  const children = doc.content || [];
  for (const node of children) {
    blockPos += 1;

    if (node.type === 'newAct') {
      const actNumber = (node.attrs?.actNumber ) || acts.filter(a => a.actNumber > 0).length + 1;
      const actName = (node.attrs?.actName ) || defaultActName(actNumber);
      const customName = (node.attrs?.customName ) || '';
      currentAct = {
        actNumber,
        actName,
        customName,
        docPos: blockPos,
        sequences: [],
        orphanScenes: [],
        scenes: [],
      };
      acts.push(currentAct);
      blockPos += 2;
      continue;
    }

    if (node.type === 'section') {
      const level = Math.max(1, Number(node.attrs?.level) || 1);
      const entry = {
        level,
        title: singleLine(getText(node)),
        synopsis: (node.attrs?.synopsis ) || '',
        sectionIndex: sectionIndex++,
        scenes: [],
        children: [],
      };
      while (openSections.length > 0 && openSections[openSections.length - 1].level >= level) {
        openSections.pop();
      }
      if (openSections.length === 0) sections.push(entry);
      else openSections[openSections.length - 1].children.push(entry);
      openSections.push(entry);
      blockPos += 2;
      continue;
    }

    if (node.type === 'endOfAct') {
      // Close current act — subsequent scenes until next newAct are unassigned
      currentAct = null;
      blockPos += 2;
      continue;
    }

    if (node.type === 'sceneHeading') {
      // Displayed as a single-line label in the structure panel and navigator.
      const heading = singleLine(getText(node));
      const sequenceId = (node.attrs?.sequenceId ) || null;
      const scene = {
        sceneIndex,
        heading,
        docPos: blockPos,
        sequenceId,
        sequenceName: (node.attrs?.sequenceName ) || null,
        sequenceColor: safeSequenceColor(node.attrs?.sequenceColor) || null,
      };

      // Target act: current act, or create an implicit Prologue if no acts yet
      let targetAct = currentAct;
      if (!targetAct) {
        if (acts.length === 0 || acts[acts.length - 1].actNumber !== 0) {
          pushImplicitAct();
        }
        targetAct = acts[acts.length - 1];
      }
      targetAct.scenes.push(scene);
      sceneActMap.set(sceneIndex, targetAct.actNumber > 0 ? targetAct.actNumber : null);
      // A scene belongs to the deepest Section still open above it.
      if (openSections.length > 0) openSections[openSections.length - 1].scenes.push(scene);

      // Attach to sequence if applicable
      if (sequenceId) {
        // Find or create a per-act copy of this sequence so scenes list stays local
        let actSeq = targetAct.sequences.find((s) => s.id === sequenceId);
        if (!actSeq) {
          actSeq = {
            id: sequenceId,
            name: scene.sequenceName || 'Untitled Sequence',
            color: safeSequenceColor(scene.sequenceColor) || '#64748b',
            scenes: [],
          };
          targetAct.sequences.push(actSeq);
        }
        actSeq.scenes.push(scene);
      } else {
        targetAct.orphanScenes.push(scene);
      }

      sceneIndex++;
      blockPos += 2;
      continue;
    }

    // Other block — rough size estimate for position tracking
    blockPos += Math.max(2, getText(node).length + 2);
  }

  return {
    acts,
    sections,
    totalSections: sectionIndex,
    sceneActMap,
    totalScenes: sceneIndex,
  };
}

/**
 * Map a 0-based scene index to "Act N" label, or empty string if no acts.
 * Used by the Scenes tab to render a small act badge next to each scene.
 */
export function sceneActLabel(structure, sceneIndex) {
  const actNumber = structure.sceneActMap.get(sceneIndex);
  if (actNumber == null || actNumber <= 0) return '';
  return `A${actNumber}`;
}
