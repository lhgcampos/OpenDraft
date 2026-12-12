/** Per-device SmartType vocabulary. Empty lists are deliberate, not missing settings. */


export const DEFAULT_SMARTTYPE_LISTS = {
  scenePrefixes: ['INT. ', 'EXT. ', 'INT./EXT. ', 'EST. ', 'I/E. '],
  times: [
    'DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING',
    'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME',
  ],
  characterExtensions: ['(V.O.)', '(O.S.)', '(O.C.)', "(CONT'D)"],
  transitions: [
    'CUT TO:', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:',
    'FADE TO:', 'FADE OUT.', 'FADE TO BLACK.', 'INTERCUT WITH:',
  ],
};

export function normalizeSmartTypeLists(raw) {
  const record = raw && typeof raw === 'object' ? raw  : {};
  const clean = (key) => {
    const value = record[key];
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      return [...DEFAULT_SMARTTYPE_LISTS[key]];
    }
    const result = [];
    for (const item of value ) {
      let text = item.replace(/\s+/g, ' ').trim().toUpperCase();
      if (key === 'characterExtensions') text = text.replace(/^\(+|\)+$/g, '').trim();
      if (!text) continue;
      if (key === 'characterExtensions') text = `(${text})`;
      if (key === 'scenePrefixes') text += ' ';
      if (!result.includes(text)) result.push(text);
    }
    return result;
  };
  return {
    scenePrefixes: clean('scenePrefixes'), times: clean('times'),
    characterExtensions: clean('characterExtensions'), transitions: clean('transitions'),
  };
}

/** Literal, longest-prefix match; punctuation is never interpreted as a regexp. */
export function matchScenePrefix(text, prefixes) {
  let best = null;
  for (const value of prefixes) {
    const prefix = value.trim();
    if (!prefix || text.slice(0, prefix.length).toUpperCase() !== prefix.toUpperCase()) continue;
    const space = /^\s+/.exec(text.slice(prefix.length));
    if (!space) continue;
    const length = prefix.length + space[0].length;
    if (!best || length > best.length) best = { prefix, length };
  }
  return best;
}

const STANDARD_SCENE_PREFIX = /^(INT\.?\/?EXT\.?|EXT\.?\/?INT\.?|INT\.?|EXT\.?|I\/E\.?|EST\.?)\s+/i;

export function isStandardScenePrefix(prefix) {
  const text = `${prefix.trim()} `;
  return STANDARD_SCENE_PREFIX.exec(text)?.[0].length === text.length;
}

/** Consume an intro followed by further intros or an INT./EXT. prefix. */
export function matchScenePrefixChain(text, prefixes)

 {
  const matches = [];
  let from = 0;
  while (from < text.length) {
    const rest = text.slice(from);
    const custom = matchScenePrefix(rest, prefixes);
    const standard = STANDARD_SCENE_PREFIX.exec(rest)?.[0];
    const match = custom && custom.length >= (standard?.length ?? 0)
      ? custom
      : standard ? { prefix: standard.trim(), length: standard.length } : null;
    if (!match) break;
    const to = from + match.length;
    matches.push({ prefix: match.prefix, from, to, standard: isStandardScenePrefix(match.prefix) });
    from = to;
  }
  return matches;
}
