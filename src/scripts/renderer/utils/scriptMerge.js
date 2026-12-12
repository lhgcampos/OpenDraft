import { prepareReviewSave, restoreReviewContent, REVIEW_SNAPSHOT_KEY } from './reviewSave.js';
import { jsonBlockText } from './nodeText.js';
import { PLUGIN_DATA_KEY } from './pluginData.js';


// ── Canonical comparison ───────────────────────────────────────────────────

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.entries(value )
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item))
      .join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

const same = (a, b) => canonical(a) === canonical(b);

// ── Sequence alignment ─────────────────────────────────────────────────────

/** Above this many table cells the alignment falls back to linear memory. */
const MAX_TABLE_CELLS = 4_000_000;

function lcsRow(a, a0, a1, b, b0, b1, reverse) {
  const m = b1 - b0;
  let prev = new Int32Array(m + 1);
  let cur = new Int32Array(m + 1);
  if (!reverse) {
    for (let i = a0; i < a1; i++) {
      for (let j = 0; j < m; j++) cur[j + 1] = a[i] === b[b0 + j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]);
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
  } else {
    for (let i = a1 - 1; i >= a0; i--) {
      for (let j = m - 1; j >= 0; j--) cur[j] = a[i] === b[b0 + j] ? prev[j + 1] + 1 : Math.max(prev[j], cur[j + 1]);
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
  }
  return prev;
}

function hirschberg(a, a0, a1, b, b0, b1, out) {
  if (a0 >= a1 || b0 >= b1) return;
  if (a1 - a0 === 1) {
    for (let j = b0; j < b1; j++) if (a[a0] === b[j]) { out.push([a0, j]); return; }
    return;
  }
  const mid = a0 + ((a1 - a0) >> 1);
  const left = lcsRow(a, a0, mid, b, b0, b1, false);
  const right = lcsRow(a, mid, a1, b, b0, b1, true);
  let best = -1;
  let split = b0;
  for (let j = 0; j <= b1 - b0; j++) {
    if (left[j] + right[j] > best) { best = left[j] + right[j]; split = b0 + j; }
  }
  hirschberg(a, a0, mid, b, b0, split, out);
  hirschberg(a, mid, a1, b, split, b1, out);
}

/** Longest common subsequence of two key lists, as ascending index pairs. */
export function alignKeys(a, b) {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix
    && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const pairs = [];
  for (let k = 0; k < prefix; k++) pairs.push([k, k]);
  const a0 = prefix, a1 = a.length - suffix, b0 = prefix, b1 = b.length - suffix;
  const n = a1 - a0, m = b1 - b0;
  if (n > 0 && m > 0) {
    if (n * m <= MAX_TABLE_CELLS) {
      const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
      for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
          dp[i][j] = a[a0 + i - 1] === b[b0 + j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
      const middle = [];
      let i = n, j = m;
      while (i > 0 && j > 0) {
        if (a[a0 + i - 1] === b[b0 + j - 1]) { middle.push([a0 + i - 1, b0 + j - 1]); i--; j--; }
        else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
        else j--;
      }
      pairs.push(...middle.reverse());
    } else {
      hirschberg(a, a0, a1, b, b0, b1, pairs);
    }
  }
  for (let k = 0; k < suffix; k++) pairs.push([a.length - suffix + k, b.length - suffix + k]);
  return pairs;
}


/** diff3: split three sequences into stable runs (equal on all three) and the
 * unstable regions between them. */
export function diff3Regions(base, device, cloud) {
  const toDevice = new Map(alignKeys(base, device));
  const toCloud = new Map(alignKeys(base, cloud));
  const regions = [];
  let b = 0, d = 0, c = 0;
  const pushUnstable = (b1, d1, c1) => {
    if (b1 > b || d1 > d || c1 > c) regions.push({ stable: false, base: [b, b1], device: [d, d1], cloud: [c, c1] });
  };
  for (let i = 0; i < base.length; i++) {
    const di = toDevice.get(i);
    const ci = toCloud.get(i);
    if (di === undefined || ci === undefined || di < d || ci < c) continue;
    pushUnstable(i, di, ci);
    const last = regions[regions.length - 1];
    if (last?.stable && last.base[1] === i && last.device[1] === di && last.cloud[1] === ci) {
      last.base[1]++; last.device[1]++; last.cloud[1]++;
    } else {
      regions.push({ stable: true, base: [i, i + 1], device: [di, di + 1], cloud: [ci, ci + 1] });
    }
    b = i + 1; d = di + 1; c = ci + 1;
  }
  pushUnstable(base.length, device.length, cloud.length);
  return regions;
}

// ── The script body ────────────────────────────────────────────────────────

function blocksOf(content) {
  const blocks = content?.content;
  return Array.isArray(blocks) ? blocks  : [];
}

const SCENE_TYPES = new Set(['sceneHeading', 'heading']);

function sceneBefore(blocks, end) {
  for (let i = Math.min(end, blocks.length) - 1; i >= 0; i--) {
    if (SCENE_TYPES.has(String(blocks[i]?.type))) return jsonBlockText(blocks[i]).trim() || null;
  }
  return null;
}

/** When both sides changed one region, keep the parts at its edges that they
 * changed identically out of the conflict, so it shows only what really differs. */
function trimCommon(device, cloud, deviceKeys, cloudKeys) {
  let head = 0;
  while (head < deviceKeys.length && head < cloudKeys.length && deviceKeys[head] === cloudKeys[head]) head++;
  let tail = 0;
  while (tail < deviceKeys.length - head && tail < cloudKeys.length - head
    && deviceKeys[deviceKeys.length - 1 - tail] === cloudKeys[cloudKeys.length - 1 - tail]) tail++;
  return {
    head: device.slice(0, head),
    tail: device.slice(device.length - tail),
    device: device.slice(head, device.length - tail),
    cloud: cloud.slice(head, cloud.length - tail),
  };
}

/** One side's change to a region: base paragraphs [b0, b1) became side
 * paragraphs [s0, s1). b0 === b1 is an insertion at that gap. */


function hunksOf(side, baseKeys, sideKeys) {
  const pairs = alignKeys(baseKeys, sideKeys);
  const hunks = [];
  let b = 0, s = 0;
  for (const [i, j] of [...pairs, [baseKeys.length, sideKeys.length] ]) {
    if (i > b || j > s) hunks.push({ side, b0: b, b1: i, s0: s, s1: j });
    b = i + 1; s = j + 1;
  }
  return { hunks, matched: new Map(pairs) };
}

/** Two changes from different sides touch the same base paragraphs (or insert
 * at the same place). A change that only borders another does not. */
function overlaps(x, y) {
  const xi = x.b0 === x.b1, yi = y.b0 === y.b1;
  if (xi && yi) return x.b0 === y.b0;
  if (xi) return y.b0 < x.b0 && x.b0 < y.b1;
  if (yi) return x.b0 < y.b0 && y.b0 < x.b1;
  return x.b0 < y.b1 && y.b0 < x.b1;
}


/** Diff each side against the base within one region and group the changes
 * that overlap; each group is taken from its one side, or is a conflict. */
function groupHunks(device, cloud) {
  const all = [...device, ...cloud];
  const parent = all.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  // Both lists are in base order and disjoint, so each device change is only
  // checked against the cloud changes near it.
  let from = 0;
  for (let i = 0; i < device.length; i++) {
    while (from < cloud.length && cloud[from].b1 < device[i].b0) from++;
    for (let j = from; j < cloud.length; j++) {
      if (cloud[j].b0 > device[i].b1) break;
      if (overlaps(device[i], cloud[j])) parent[find(i)] = find(device.length + j);
    }
  }
  const groups = new Map();
  all.forEach((hunk, i) => {
    const root = find(i);
    const group = groups.get(root);
    if (!group) groups.set(root, { b0: hunk.b0, b1: hunk.b1, hunks: [hunk] });
    else {
      group.b0 = Math.min(group.b0, hunk.b0);
      group.b1 = Math.max(group.b1, hunk.b1);
      group.hunks.push(hunk);
    }
  });
  // An insertion at a gap goes before a change that starts there.
  return [...groups.values()].sort((a, b) => a.b0 - b.b0 || a.b1 - b.b1);
}

/** What one side holds in place of base paragraphs [b0, b1) of a group. */
function sideRange(group, side, matched) {
  const own = group.hunks.filter(hunk => hunk.side === side);
  if (group.b0 === group.b1) return own.length ? [own[0].s0, own[0].s1] : null;
  const first = own.find(hunk => hunk.b0 === group.b0);
  const last = own.find(hunk => hunk.b1 === group.b1);
  const start = first ? first.s0 : matched.get(group.b0);
  const end = last ? last.s1 : (matched.get(group.b1 - 1) ?? -2) + 1;
  return start === undefined || end < start ? null : [start, end];
}

function mergeBody(
  base, device, cloud, twoWay,
  conflicts, counts,
) {
  const keys = (blocks) => blocks.map(canonical);
  const deviceKeys = keys(device), cloudKeys = keys(cloud);
  // Without a base, the paragraphs the two copies share stand in for it: they
  // anchor the alignment, and everything between them is asked about.
  if (twoWay) base = alignKeys(deviceKeys, cloudKeys).map(([i]) => device[i]);
  const baseKeys = keys(base);
  const segments = [];
  const push = (segment) => {
    const last = segments[segments.length - 1];
    if (segment.kind === 'same' && last?.kind === 'same') last.blocks.push(...segment.blocks);
    else if (segment.kind !== 'same' || segment.blocks.length) segments.push(segment);
  };

  /** Base paragraphs [b0, b1) became device [d0, d1) and cloud [c0, c1). Takes
   * them when only one side (or both alike) changed them; false otherwise. */
  const settle = (b0, b1, d0, d1, c0, c1) => {
    const b = base.slice(b0, b1), d = device.slice(d0, d1), c = cloud.slice(c0, c1);
    const bk = baseKeys.slice(b0, b1).join('\n');
    const dk = deviceKeys.slice(d0, d1).join('\n');
    const ck = cloudKeys.slice(c0, c1).join('\n');
    if (dk === ck) {
      if (dk === bk && !twoWay) push({ kind: 'same', blocks: d });
      else if (d.length || b.length) push({ kind: 'auto', from: 'both', blocks: d, replaced: b });
      return true;
    }
    if (twoWay) return false;
    if (dk === bk) { counts.cloud++; push({ kind: 'auto', from: 'cloud', blocks: c, replaced: b }); return true; }
    if (ck === bk) { counts.device++; push({ kind: 'auto', from: 'device', blocks: d, replaced: b }); return true; }
    return false;
  };

  /** Both sides changed the same place: ask, leaving out what they changed alike at its edges. */
  const ask = (b0, b1, d0, d1, c0, c1) => {
    const d = device.slice(d0, d1), c = cloud.slice(c0, c1);
    const trimmed = trimCommon(d, c, deviceKeys.slice(d0, d1), cloudKeys.slice(c0, c1));
    if (trimmed.head.length) push({ kind: 'auto', from: 'both', blocks: trimmed.head, replaced: [] });
    const id = `text-${conflicts.length}`;
    conflicts.push({
      kind: 'text', id, base: base.slice(b0, b1), device: trimmed.device, cloud: trimmed.cloud,
      scene: sceneBefore(device, d0 + trimmed.head.length + 1) ?? sceneBefore(cloud, c0 + 1),
    });
    push({ kind: 'conflict', conflictId: id });
    if (trimmed.tail.length) push({ kind: 'auto', from: 'both', blocks: trimmed.tail, replaced: [] });
  };

  /** Diff each side against the base within one region, then take each change
   * that no change on the other side overlaps from its own side, and ask only
   * about those that do. False when that would not split the region. */
  const mergeHunks = (region) => {
    const [rb, rbEnd] = region.base, [rd, rdEnd] = region.device, [rc, rcEnd] = region.cloud;
    const bks = baseKeys.slice(rb, rbEnd);
    const dev = hunksOf('device', bks, deviceKeys.slice(rd, rdEnd));
    const cl = hunksOf('cloud', bks, cloudKeys.slice(rc, rcEnd));
    const groups = groupHunks(dev.hunks, cl.hunks);
    if (groups.length < 2) return false;
    // Where a side stands at a gap of the base, for a group it adds nothing to.
    const gapAt = (side, gap) => {
      if (gap === 0) return 0;
      const before = side.matched.get(gap - 1);
      if (before !== undefined) return before + 1;
      return side.hunks.find(hunk => hunk.b0 < gap && hunk.b1 >= gap)?.s1 ?? 0;
    };
    // Plan the whole region first, so anything inconsistent falls back to one question.
    const plan = [];
    let cursor = 0;
    for (const group of groups) {
      if (group.b0 < cursor) return false;
      const d = sideRange(group, 'device', dev.matched) ?? (group.b0 === group.b1 ? [gapAt(dev, group.b0), gapAt(dev, group.b0)] : null);
      const c = sideRange(group, 'cloud', cl.matched) ?? (group.b0 === group.b1 ? [gapAt(cl, group.b0), gapAt(cl, group.b0)] : null);
      if (!d || !c) return false;
      for (let i = cursor; i < group.b0; i++) if (!dev.matched.has(i) || !cl.matched.has(i)) return false;
      plan.push({ group, d: d , c: c  });
      cursor = group.b1;
    }
    for (let i = cursor; i < bks.length; i++) if (!dev.matched.has(i) || !cl.matched.has(i)) return false;
    cursor = 0;
    const keep = (to) => {
      for (let i = cursor; i < to; i++) push({ kind: 'same', blocks: [device[rd + dev.matched.get(i)]] });
    };
    for (const { group, d, c } of plan) {
      keep(group.b0);
      const args = [rb + group.b0, rb + group.b1, rd + d[0], rd + d[1], rc + c[0], rc + c[1]] ;
      if (!settle(...args)) ask(...args);
      cursor = group.b1;
    }
    keep(bks.length);
    return true;
  };

  for (const region of diff3Regions(baseKeys, deviceKeys, cloudKeys)) {
    const [b0, b1] = region.base, [d0, d1] = region.device, [c0, c1] = region.cloud;
    if (region.stable) { push({ kind: 'same', blocks: device.slice(d0, d1) }); continue; }
    if (settle(b0, b1, d0, d1, c0, c1)) continue;
    // Neighbouring paragraphs edited on different sides (a line of dialogue
    // here, its parenthetical there; a line removed here, the next one edited
    // there and a line added after it) are one region to diff3, which git would
    // call a conflict. Diff each side against the base within the region so
    // each change no change on the other side overlaps is taken on its own.
    // Paragraphs are never paired up by position: a side that replaced two
    // paragraphs with two others may have edited one and removed the other.
    if (!twoWay && mergeHunks(region)) continue;
    ask(b0, b1, d0, d1, c0, c1);
  }
  return segments;
}

// ── Metadata ───────────────────────────────────────────────────────────────


const isRecordList = (value) =>
  Array.isArray(value) && value.length > 0
  && value.every(item => !!item && typeof item === 'object' && !Array.isArray(item)
    && typeof (item ).id === 'string');

const isPrimitiveList = (value) =>
  Array.isArray(value) && value.length > 0 && value.every(item => item === null || typeof item !== 'object');

/** A list either side could be: empty lists fit both shapes. */
const listKind = (...values) => {
  const present = values.filter(value => Array.isArray(value) && value.length > 0);
  if (!present.length || !values.every(value => value === undefined || Array.isArray(value))) return null;
  if (present.every(isRecordList)) return 'records';
  if (present.every(isPrimitiveList)) return 'primitives';
  return null;
};

/** A readable name for a record, from whichever of the usual fields it has. */
export function recordLabel(record) {
  if (!record || typeof record !== 'object') return '';
  const item = record ;
  for (const field of ['name', 'title', 'text', 'label', 'content', 'description', 'note']) {
    const value = item[field];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 80);
  }
  return '';
}

function mergeRecords(
  key, base, device, cloud,
  twoWay, conflicts,
) {
  const byId = (list) => new Map((list ?? []).map(item => [item.id, item]));
  const b = byId(base), d = byId(device), c = byId(cloud);
  // Device order first; records only the cloud has go in after the record that
  // precedes them there, so a new note lands near where it was written.
  const order = [...d.keys()];
  const cloudOrder = [...c.keys()];
  cloudOrder.forEach((id, index) => {
    if (d.has(id)) return;
    const previous = cloudOrder.slice(0, index).reverse().find(other => order.includes(other));
    order.splice(previous === undefined ? order.length : order.indexOf(previous) + 1, 0, id);
  });
  const merged = [];
  for (const id of order) {
    const bv = b.get(id), dv = d.get(id), cv = c.get(id);
    let value;
    if (same(dv, cv)) value = dv;
    else if (twoWay && (dv === undefined || cv === undefined)) value = dv ?? cv; // keep, never assume a deletion
    else if (!twoWay && same(dv, bv)) value = cv;
    else if (!twoWay && same(cv, bv)) value = dv;
    else {
      conflicts.push({
        kind: 'item', id: `item-${conflicts.length}`, key, itemId: id,
        label: recordLabel(dv) || recordLabel(cv) || recordLabel(bv), device: dv, cloud: cv,
      });
      // A placeholder keeps the record's place for the choice made later.
      merged.push({ id, __conflict: conflicts[conflicts.length - 1].id } );
      continue;
    }
    if (value !== undefined) merged.push(value);
  }
  return merged;
}

function mergePrimitives(base, device, cloud, twoWay) {
  const b = new Set((base ?? []).map(canonical));
  const d = new Set((device ?? []).map(canonical));
  const c = new Set((cloud ?? []).map(canonical));
  const out = [];
  const seen = new Set();
  for (const value of [...(device ?? []), ...(cloud ?? [])]) {
    const key = canonical(value);
    if (seen.has(key)) continue;
    seen.add(key);
    // Removed on one side, still there unchanged on the other: removed.
    const removed = !twoWay && b.has(key) && (!d.has(key) || !c.has(key));
    if (!removed) out.push(value);
  }
  return out;
}

const isPlainObject = (value) =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Metadata kept as a map of independent entries, merged entry by entry. */
const KEYED_MAPS = new Set([PLUGIN_DATA_KEY]);

/** Merge a map entry by entry, e.g. `_pluginData` by plugin id, so two plugins
 * changing their own data on different sides do not clash. An entry both sides
 * changed differently is a conflict, held in place by a marker. */
function mergeKeyed(
  key, base, device,
  cloud, twoWay, conflicts,
) {
  const out = {};
  for (const id of new Set([...Object.keys(device ?? {}), ...Object.keys(cloud ?? {})])) {
    const bv = base?.[id], dv = device?.[id], cv = cloud?.[id];
    let value;
    if (same(dv, cv)) value = dv;
    else if (twoWay && (dv === undefined || cv === undefined)) value = dv ?? cv;
    else if (!twoWay && same(dv, bv)) value = cv;
    else if (!twoWay && same(cv, bv)) value = dv;
    else {
      const conflictId = `item-${conflicts.length}`;
      conflicts.push({ kind: 'item', id: conflictId, key, itemId: id, label: id, device: dv, cloud: cv });
      out[id] = { __conflict: conflictId };
      continue;
    }
    if (value !== undefined) out[id] = value;
  }
  return out;
}

function mergeMetadata(
  base, device, cloud, twoWay,
  conflicts,
) {
  const out = {};
  const keys = new Set([...Object.keys(device), ...Object.keys(cloud)]);
  keys.delete('content');
  for (const key of keys) {
    const bv = base?.[key], dv = device[key], cv = cloud[key];
    if (same(dv, cv)) { if (dv !== undefined) out[key] = dv; continue; }
    // Not counted as changes: an editor writes default settings on its first
    // save, and the count the writer sees is of changes to the script itself.
    if (!twoWay && same(dv, bv)) { if (cv !== undefined) out[key] = cv; continue; }
    if (!twoWay && same(cv, bv)) { if (dv !== undefined) out[key] = dv; continue; }
    if (twoWay && (dv === undefined || cv === undefined)) { out[key] = dv ?? cv; continue; }
    const kind = listKind(bv, dv, cv);
    if (KEYED_MAPS.has(key) && [bv, dv, cv].every(value => value === undefined || isPlainObject(value))) {
      out[key] = mergeKeyed(key, bv , dv ,
        cv , twoWay, conflicts);
    } else if (kind === 'records') {
      out[key] = mergeRecords(key, bv , dv , cv , twoWay, conflicts);
    } else if (kind === 'primitives') {
      out[key] = mergePrimitives(bv , dv , cv , twoWay);
    } else {
      conflicts.push({ kind: 'item', id: `item-${conflicts.length}`, key, label: '', device: dv, cloud: cv });
    }
  }
  return out;
}

// ── Public API ─────────────────────────────────────────────────────────────

function restored(content) {
  if (!content || typeof content !== 'object') return null;
  const full = { ...restoreReviewContent(content) };
  delete full[REVIEW_SNAPSHOT_KEY];
  return full;
}

export function mergeScripts(
  base, device, cloud,
) {
  const b = restored(base);
  const d = restored(device) ?? {};
  const c = restored(cloud) ?? {};
  const twoWay = !b;
  const conflicts = [];
  const counts = { device: 0, cloud: 0 };
  const segments = mergeBody(blocksOf(b), blocksOf(d), blocksOf(c), twoWay, conflicts, counts);
  const metadata = mergeMetadata(b, d, c, twoWay, conflicts);
  return {
    segments, conflicts, metadata, twoWay,
    autoFromDevice: counts.device, autoFromCloud: counts.cloud,
    identical: same(d, c),
  };
}

/** A conflict's options. A whole value or a single record cannot be kept twice. */
export function choicesFor(conflict) {
  if (conflict.kind === 'text') return ['device', 'cloud', 'both'];
  return ['device', 'cloud'];
}

/** Every conflict has a choice. */
export function mergeComplete(result, choices) {
  return result.conflicts.every(conflict => !!choices[conflict.id]);
}

/** Build the merged script from the result and the writer's choices. A conflict
 * left without a choice keeps this device's side. */
export function applyMerge(result, choices) {
  const conflicts = new Map(result.conflicts.map(conflict => [conflict.id, conflict]));
  const pick = (id) => choices[id] ?? 'device';
  const body = [];
  for (const segment of result.segments) {
    if (segment.kind !== 'conflict') { body.push(...segment.blocks); continue; }
    const conflict = conflicts.get(segment.conflictId);
    if (conflict?.kind !== 'text') continue;
    const choice = pick(conflict.id);
    if (choice === 'device' || choice === 'both') body.push(...conflict.device);
    if (choice === 'cloud' || choice === 'both') body.push(...conflict.cloud);
  }
  const markerOf = (item) => item && typeof item === 'object' ? (item ).__conflict : undefined;
  const chosenFor = (marker) => {
    const conflict = conflicts.get(marker) ;
    return conflict && (pick(marker) === 'cloud' ? conflict.cloud : conflict.device);
  };
  const metadata = {};
  for (const [key, value] of Object.entries(result.metadata)) {
    if (Array.isArray(value)) {
      metadata[key] = value.flatMap(item => {
        const marker = markerOf(item);
        if (!marker) return [item];
        const chosen = chosenFor(marker);
        return chosen === undefined ? [] : [chosen];
      });
    } else if (KEYED_MAPS.has(key) && isPlainObject(value)) {
      const entries = {};
      for (const [id, item] of Object.entries(value)) {
        const marker = markerOf(item);
        const chosen = marker ? chosenFor(marker) : item;
        if (chosen !== undefined) entries[id] = chosen;
      }
      metadata[key] = entries;
    } else {
      metadata[key] = value;
    }
  }
  for (const conflict of result.conflicts) {
    if (conflict.kind !== 'item' || conflict.itemId !== undefined) continue;
    const chosen = pick(conflict.id) === 'cloud' ? conflict.cloud : conflict.device;
    if (chosen !== undefined) metadata[conflict.key] = chosen;
  }
  // An empty document still needs one block to open in the editor.
  const content = body.length ? body : [{ type: 'sceneHeading', content: [] }];
  return prepareReviewSave({ type: 'doc', ...metadata, content });
}

/** Merge without asking: the merged script when nothing conflicts, else null. */
export function autoMerge(
  base, device, cloud,
) {
  if (!base) return null;
  const result = mergeScripts(base, device, cloud);
  return result.conflicts.length ? null : applyMerge(result, {});
}

/** The copies a merge was built from. `device` is absent when the caller keeps
 * its own (an open editor's text). */


/** Marks an error as "the merge was built on a copy that has changed since":
 * nothing was saved, and the dialog builds the merge again from `copies`. */
export function withMergeCopies(error, copies) {
  return Object.assign(error, { mergeCopies: copies });
}

/** The copies to rebuild a merge from, when `error` says it went out of date. */
export function outdatedMergeCopies(error) {
  const copies = error && typeof error === 'object' ? (error ).mergeCopies : undefined;
  return copies && typeof copies === 'object' && copies.cloud && typeof copies.cloud === 'object' ? copies : null;
}

/** Plain text of some paragraphs, for previews. */
export function blocksText(blocks) {
  return blocks.map(block => jsonBlockText(block));
}
