import { characterNameInBlock, isAllLower, wholeWordMatches } from '../editor/characterRename.js';
import { renameCharacterData, } from '../stores/editorStore.js';
import { renamedCharacterAttr } from './sceneDetails.js';
import { locationNamed, normalizeLocationName, parseLocationFromHeading } from './locationData.js';

import { characterKey } from './nodeText.js';
import { readRevisionState } from './revisionState.js';
import { REVISION_ATTR, REVISION_CARRIER } from '../editor/revisionMarks.js';


/**
 * A block's inline content as text in which every non-text inline node (a
 * hard break, an image, a footnote marker) takes one character, as the
 * editor's rename reads a block, so offsets line up with its children.
 */
function inlineText(node) {
  return (node.content ?? []).map((child) => (
    child.type === 'text' ? child.text ?? '' : child.type === 'hardBreak' ? '\n' : '￼'
  )).join('');
}

/** Every block holding text, with where it sits in the document. */
function textBlocks(doc) {
  const out = [];
  const walk = (node, path) => {
    const children = node.content ?? [];
    if (children.some((c) => c.type === 'text')) {
      out.push({ node, path, text: inlineText(node) });
      return;
    }
    children.forEach((child, i) => walk(child, [...path, i]));
  };
  walk(doc, []);
  return out;
}

const sameLocation = (a, b) => normalizeLocationName(a) === normalizeLocationName(b);

/** Where `oldName` would change to `newName` in one script. */
export function findRenameChanges(doc, kind, oldName, newName) {
  const changes = [];
  const key = kind === 'character' ? characterKey(oldName) : normalizeLocationName(oldName);
  if (!key || !newName.trim()) return changes;
  for (const block of textBlocks(doc)) {
    const type = block.node.type ?? '';
    let found;
    if (kind === 'character') {
      found = characterNameInBlock(type, block.text, key, newName).matches;
    } else {
      const all = wholeWordMatches(block.text, key, newName);
      if (type === 'sceneHeading' && sameLocation(parseLocationFromHeading(block.text), key)) {
        found = all.slice(0, 1).map((m) => ({ ...m, kind: 'heading' }));
      } else {
        found = type === 'character' ? [] : all.filter((m) => !isAllLower(m.text)).map((m) => ({ ...m, kind: 'mention' }));
      }
    }
    const context = block.text.replace(/[\n￼]/g, ' ');
    for (const m of found) {
      changes.push({
        id: `${block.path.join('.')}:${m.at}`, kind: m.kind, text: m.text, replacement: m.replacement,
        blockType: type, context, contextOffset: m.at,
      });
    }
  }
  return changes;
}

/**
 * A block's children with each range replaced, the new text keeping the
 * marks of the text it starts in. Ranges hold only letters and spaces, so
 * they never cross an inline node.
 */
export function rewriteInline(
  children,
  ranges,
  revision = null,
) {
  const sorted = [...ranges].sort((a, b) => a.at - b.at);
  const out = [];
  const replaced = (child, text) => {
    if (!revision) return { ...child, text };
    const marks = child.marks ?? [];
    const style = marks.find((m) => m.type === REVISION_CARRIER);
    const others = marks.filter((m) => m !== style);
    return { ...child, text, marks: [...others, { type: REVISION_CARRIER, attrs: { ...(style?.attrs ?? {}), [REVISION_ATTR]: revision } }] };
  };
  const piece = (text, child) => {
    if (text) out.push({ ...child, text });
  };
  let pos = 0;
  let r = 0;
  for (const child of children) {
    if (child.type !== 'text') {
      out.push(child);
      pos += 1;
      continue;
    }
    const text = child.text ?? '';
    const start = pos;
    let cursor = 0;
    // A range begun in an earlier text node runs on into this one: its
    // replacement is already out, so the text it covers here is dropped.
    if (r < sorted.length && sorted[r].at < start) {
      const end = sorted[r].end - start;
      if (end >= text.length) {
        if (end === text.length) r++;
        pos += text.length;
        continue;
      }
      cursor = end;
      r++;
    }
    while (r < sorted.length && sorted[r].at < start + text.length) {
      const range = sorted[r];
      piece(text.slice(cursor, range.at - start), child);
      out.push(replaced(child, range.replacement));
      if (range.end <= start + text.length) {
        cursor = range.end - start;
        r++;
      } else {
        cursor = text.length;
        break;
      }
    }
    piece(text.slice(cursor), child);
    pos += text.length;
  }
  // Join neighbouring text with the same marks, as the editor keeps it.
  return out.reduce((joined, node) => {
    const last = joined[joined.length - 1];
    if (last?.type === 'text' && node.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])) {
      joined[joined.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') };
    } else {
      joined.push(node);
    }
    return joined;
  }, []);
}

function parsed(value, fallback) {
  if (typeof value === 'string') {
    try { return JSON.parse(value) ; } catch { return fallback; }
  }
  return (value ) ?? fallback;
}

/** A node at `path` in a copy-on-write tree: each step copied on the way down. */
function cloneTo(root, path) {
  let node = root;
  for (const i of path) {
    const content = [...(node.content ?? [])];
    content[i] = { ...content[i] };
    node.content = content;
    node = content[i];
  }
  return node;
}

/**
 * Whether a script's character details follow the rename: only when every
 * cue is renamed, or the script would keep cues for a name whose profile,
 * relationships and tags had moved away.
 */
export function renamesCharacterData(changes, chosen) {
  return changes.every((c) => c.kind !== 'cue' || chosen.has(c.id));
}

/**
 * The character's details renamed in `next` (a copy of `content` whose tree
 * is copied as it is written to): scene details and shot costumes wherever
 * they are, and the profiles, relationships and cast tags. How many changed.
 */
function renameCharacterDetails(content, next, from, to) {
  const root = next ;
  let changed = 0;
  const walk = (node, path) => {
    const update = renamedCharacterAttr(node.type ?? '', node.attrs, from, to);
    if (update) {
      const copy = cloneTo(root, path);
      copy.attrs = { ...copy.attrs, [update.attr]: update.value };
      changed++;
    }
    (node.content ?? []).forEach((child, i) => walk(child, [...path, i]));
  };
  walk(content , []);
  const data = {
    characterProfiles: parsed(content._characterProfiles, []),
    characterRelationships: parsed(content._characterRelationships, []),
    tags: parsed(content._tags, []),
  };
  const renamed = renameCharacterData(data, from, to);
  const keys = { characterProfiles: '_characterProfiles', characterRelationships: '_characterRelationships', tags: '_tags' } ;
  for (const [field, saved] of Object.entries(keys) ) {
    if (JSON.stringify(renamed[field]) !== JSON.stringify(data[field])) {
      next[saved] = renamed[field];
      changed++;
    }
  }
  return changed;
}

/** How many of a script's character details a rename would change, its text aside. */
export function characterDetailChanges(content, oldName, newName) {
  const from = characterKey(oldName);
  const to = characterKey(newName);
  return from && to && from !== to ? renameCharacterDetails(content, { ...content }, from, to) : 0;
}

/**
 * The script's content with the chosen changes made. Returns the new content
 * and how many places changed; the content comes back unchanged (the same
 * object) when nothing did.
 */
export function applyRenameChanges(
  content,
  kind,
  oldName,
  newName,
  chosen,
) {
  const doc = content ;
  const all = findRenameChanges(doc, kind, oldName, newName);
  const changes = all.filter((c) => chosen.has(c.id));
  const next = { ...content };
  const root = next ;
  const revisions = readRevisionState(content);
  const revision = revisions.revisionMode ? revisions.revisionColor : null;
  let changed = 0;

  const byBlock = new Map();
  for (const c of changes) {
    const [path, at] = c.id.split(':');
    const list = byBlock.get(path) ?? [];
    list.push({ at: Number(at), end: Number(at) + c.text.length, replacement: c.replacement });
    byBlock.set(path, list);
  }
  for (const [path, ranges] of byBlock) {
    const node = cloneTo(root, path ? path.split('.').map(Number) : []);
    node.content = rewriteInline(node.content ?? [], ranges, revision);
    changed += ranges.length;
  }

  if (kind === 'character' && renamesCharacterData(all, chosen)) {
    const from = characterKey(oldName);
    const to = characterKey(newName);
    if (from && to && from !== to) changed += renameCharacterDetails(content, next, from, to);
  }
  return changed ? { content: next, changed } : { content, changed: 0 };
}

/** The characters (from cues) and locations (from scene headings) a script names. */
export function namesInScript(doc) {
  const characters = new Set();
  const locations = new Set();
  for (const block of textBlocks(doc)) {
    if (block.node.type === 'character') {
      const name = characterKey(block.text.replace(/\n/g, ' ').replace(/￼/g, ''));
      if (name) characters.add(name);
    } else if (block.node.type === 'sceneHeading') {
      const name = parseLocationFromHeading(block.text);
      if (name) locations.add(name);
    }
  }
  return { characters: [...characters], locations: [...locations] };
}

/**
 * The change a project's Location Database needs once a location's headings
 * are renamed: its record takes the new name and keeps the old one as an
 * alias, so anything still written the old way (an older draft, another
 * copy) finds it too. Nothing when no record has the old name, or one
 * already has the new name — the renamed headings belong to that one.
 */
export function locationRenamePatch(
  locations,
  oldName,
  newName,
) {
  const from = normalizeLocationName(oldName);
  const to = normalizeLocationName(newName);
  const entry = locationNamed(locations, from);
  if (!entry || !to || from === to || locationNamed(locations, to)) return null;
  // Its own name: renamed, the old one kept as an alias. One of its aliases:
  // the new name joins them, so the renamed headings still find it.
  const renamed = entry.name === from;
  return {
    id: entry.id,
    patch: {
      name: renamed ? to : entry.name,
      aliases: [...new Set([...entry.aliases, renamed ? from : to])].filter((alias) => alias !== (renamed ? to : entry.name)),
    },
  };
}

/**
 * The scripts a rename dialog stays open on after a rename that left some
 * alone: the renamed ones drop out, and one that changed in the meantime is
 * shown as it is now. `ticks` loses the choices made against a changed
 * script's old text (keyed `scriptId|changeId`), so they start afresh.
 */
export function remainingAfterRename(
  scripts,
  ticks,
  renamed,
  refreshed,
) {
  return {
    scripts: scripts
      .filter((s) => !renamed.has(s.meta.id))
      .map((s) => (refreshed.has(s.meta.id) ? { ...s, content: refreshed.get(s.meta.id) } : s)),
    ticks: new Map([...ticks].filter(([key]) => {
      const scriptId = key.slice(0, key.indexOf('|'));
      return !renamed.has(scriptId) && !refreshed.has(scriptId);
    })),
  };
}
