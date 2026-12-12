import { jsonBlockText, singleLine } from './nodeText.js';
import { parseHeading } from './scriptStatistics.js';
import { cueName } from './scriptReports.js';

import { t } from '../i18n/index.js';


/** The scenes of a script as ranges of its top-level nodes. */
export function sceneRanges(doc) {
  const nodes = doc.content ?? [];
  const ranges = [];
  nodes.forEach((node, i) => {
    if (node.type !== 'sceneHeading') return;
    const heading = singleLine(jsonBlockText(node)).trim();
    if (!heading) return;
    const last = ranges[ranges.length - 1];
    if (last) last.end = i;
    const number = node.attrs?.sceneNumber;
    ranges.push({
      index: ranges.length,
      start: i,
      end: nodes.length,
      heading,
      number: number != null && String(number).trim() ? String(number) : String(ranges.length + 1),
      location: parseHeading(heading).location,
    });
  });
  return ranges;
}

const inRanges = (ranges) => (i) => ranges.some((r) => i >= r.start && i < r.end);

/** Keep the chosen scenes, whole. */
export function keepScenes(doc, sceneIndices) {
  const wanted = new Set(sceneIndices);
  return inRanges(sceneRanges(doc).filter((r) => wanted.has(r.index)));
}

/** Every scene at a location, as the scene report names it. */
export function keepLocation(doc, location) {
  const wanted = location.trim().toUpperCase();
  return inRanges(sceneRanges(doc).filter((r) => r.location === wanted));
}

/** Whether a dual-dialogue block has the character speaking in it. */
function dualHasSpeaker(node, name) {
  return (node.content ?? []).some((col) => (col.content ?? [])
    .some((c) => c.type === 'character' && cueName(jsonBlockText(c)) === name));
}

/**
 * Everything a character says: each of their cues and the speech under it —
 * the pages Final Draft prints for "pages with this character".
 */
export function keepCharacter(doc, character) {
  const name = cueName(character);
  const keep = new Set();
  let speaking = false;
  (doc.content ?? []).forEach((node, i) => {
    const type = node.type || '';
    if (type === 'character') {
      speaking = cueName(jsonBlockText(node)) === name;
      if (speaking) keep.add(i);
    } else if (type === 'dialogue' || type === 'parenthetical' || type === 'lyrics') {
      if (speaking) keep.add(i);
    } else {
      speaking = false;
      if (type === 'dualDialogue' && dualHasSpeaker(node, name)) keep.add(i);
    }
  });
  return (i) => keep.has(i);
}

/** Whether a node or anything inside it is marked with one of the tags. */
function carriesTag(node, tagIds) {
  if ((node.marks ?? []).some((m) => m.type === 'productionTag' && tagIds.has(String(m.attrs?.tagId)))) return true;
  return (node.content ?? []).some((child) => carriesTag(child, tagIds));
}

/** Every element carrying any of these production tags. */
export function keepTags(doc, tagIds) {
  const ids = new Set(tagIds);
  const keep = new Set();
  (doc.content ?? []).forEach((node, i) => { if (carriesTag(node, ids)) keep.add(i); });
  return (i) => keep.has(i);
}

/** The scenes a character speaks in — what sides for an actor start from. */
export function scenesWithCharacter(doc, character) {
  const speaks = keepCharacter(doc, character);
  return sceneRanges(doc)
    .filter((r) => {
      for (let i = r.start; i < r.end; i++) if (speaks(i)) return true;
      return false;
    })
    .map((r) => r.index);
}

/** What the Sides dialog was asked for, before it is turned into pages. */


/**
 * The page selection for a choice — the same for export and for print, so
 * what comes off the printer is what would have been saved. Null when the
 * choice is not complete yet (no scene ticked, no character to pick).
 */
export function buildPageSelection(
  doc, choice, options = {},
) {
  const built = (() => {
    switch (choice.mode) {
      case 'sides': {
        if (choice.scenes.size === 0) return null;
        const numbers = sceneRanges(doc).filter((s) => choice.scenes.has(s.index)).map((s) => s.number);
        if (numbers.length === 0) return null;
        return {
          selection: {
            keep: keepScenes(doc, choice.scenes),
            crossOutOthers: choice.crossOut,
            emptyMessage: t('messages:sides.emptyScenes'),
          },
          suffix: `Sides (Sc. ${numbers.join(', ')})`,
        };
      }
      case 'character':
        if (!choice.character) return null;
        return {
          selection: { keep: keepCharacter(doc, choice.character), emptyMessage: t('messages:sides.noLines', { name: choice.character }) },
          suffix: `Pages with ${choice.character}`,
        };
      case 'location':
        if (!choice.location) return null;
        return {
          selection: { keep: keepLocation(doc, choice.location), emptyMessage: t('messages:sides.noSceneAt', { location: choice.location }) },
          suffix: `Pages at ${choice.location}`,
        };
      case 'tag':
        if (!choice.label || choice.tagIds.length === 0) return null;
        return {
          selection: { keep: keepTags(doc, choice.tagIds), emptyMessage: t('messages:sides.notTagged', { label: choice.label }) },
          suffix: `Pages with ${choice.label.replace(/:/g, ' -')}`,
        };
    }
  })();
  if (!built || !options.twoUp) return built;
  return { selection: { ...built.selection, twoUp: true }, suffix: `${built.suffix} 2-up` };
}

/** Every speaking character, in order of first appearance. */
export function speakingCharacters(doc) {
  const names = [];
  const add = (node) => {
    if (node.type === 'character') {
      const name = cueName(jsonBlockText(node));
      if (name && !names.includes(name)) names.push(name);
    }
    if (node.type === 'dualDialogue' || node.type === 'dualDialogueColumn') (node.content ?? []).forEach(add);
  };
  (doc.content ?? []).forEach(add);
  return names;
}
