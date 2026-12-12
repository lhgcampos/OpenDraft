const WORDS = [
  'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
  'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN',
  'EIGHTEEN', 'NINETEEN', 'TWENTY',
];

function roman(n) {
  const table = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let out = '';
  let rest = n;
  for (const [value, numeral] of table) {
    while (rest >= value) { out += numeral; rest -= value; }
  }
  return out;
}

/** The act pattern used when a format has New Act but no starting outline. */
export const FALLBACK_OUTLINE = {
  opener: null, closer: null, prefix: 'ACT ', style: 'words', endPrefix: 'END OF ',
};

function starterText(node) {
  return (node.content ?? [])
    .map((child) => ('text' in child && typeof child.text === 'string' ? child.text : ''))
    .join('')
    .trim();
}

/**
 * The act pattern in a format's starting outline, or null if the outline has
 * no New Act — the format is not written in acts.
 */
export function actOutline(template) {
  const starter = template.starterDocument ?? [];
  const acts = starter.filter((n) => n.type === 'newAct').map(starterText).filter(Boolean);
  if (!acts.length) return null;
  const ends = starter.filter((n) => n.type === 'endOfAct').map(starterText).filter(Boolean);

  const numberedAt = acts.findIndex((a) => /(^|\s)(ONE|I|1)$/i.test(a));
  let prefix = FALLBACK_OUTLINE.prefix;
  let style = 'words';
  if (numberedAt >= 0) {
    const m = /^(.*?)(ONE|I|1)$/i.exec(acts[numberedAt]);
    prefix = m[1];
    style = /^1$/.test(m[2]) ? 'digits' : /^I$/i.test(m[2]) ? 'roman' : 'words';
  }
  const opener = numberedAt > 0 ? acts[0] : null;
  const closer = numberedAt >= 0 && acts.length - 1 > numberedAt ? acts[acts.length - 1] : null;

  // "END OF TEASER" closes TEASER: whatever precedes an act's name is the prefix.
  let endPrefix = null;
  if (ends.length) {
    endPrefix = FALLBACK_OUTLINE.endPrefix;
    for (const end of ends) {
      const act = acts.find((a) => end.length > a.length && end.toUpperCase().endsWith(a.toUpperCase()));
      if (act) { endPrefix = end.slice(0, end.length - act.length); break; }
    }
  }
  return { opener, closer, prefix, style, endPrefix };
}

/** "ACT THREE", "ACT III" or "ACT 3" — the outline's numbered act `n` (from 1). */
export function numberedActName(outline, n) {
  const number = outline.style === 'roman' ? roman(n)
    : outline.style === 'digits' || n > WORDS.length ? String(n)
      : WORDS[n - 1];
  return `${outline.prefix}${number}`;
}

/** The closing marker for an act, or null when the format closes none. */
export function endOfActName(outline, actName) {
  return outline.endPrefix === null ? null : `${outline.endPrefix}${actName}`;
}

function blockText(node) {
  if (typeof node.text === 'string') return node.text;
  return (node.content ?? []).map(blockText).join('');
}

/**
 * The scenes an act may open on, with estimated pages.
 *
 * Pages come from `scenePages`, the per-scene estimate the runtime display
 * uses (`computeSceneTiming` at one minute a page), when it lines up with the
 * scene headings found here; otherwise every scene counts as one page, which
 * still divides the script sensibly.
 */
export function scriptScenes(doc, scenePages) {
  const top = doc.content ?? [];
  let firstContentIndex = 0;
  while (firstContentIndex < top.length && top[firstContentIndex]?.type === 'titlePage') firstContentIndex++;

  const headings = [];
  top.forEach((node, nodeIndex) => {
    // Matches computeSceneTiming: an empty heading is a caret, not a scene.
    if (node?.type === 'sceneHeading' && blockText(node).trim()) {
      headings.push({ nodeIndex, heading: blockText(node).trim() });
    }
  });
  const pagesFor = scenePages && scenePages.length === headings.length
    ? (i) => Math.max(0, scenePages[i] || 0)
    : () => 1;

  let page = 1;
  let totalPages = 0;
  const scenes = headings.map((h, i) => {
    const pages = pagesFor(i);
    const info = { ...h, pages, startPage: Math.floor(page) };
    page += pages;
    totalPages += pages;
    return info;
  });
  return { scenes, firstContentIndex, totalPages };
}

/** Does the document already carry act breaks? */
export function hasActBreaks(doc) {
  return (doc?.content ?? []).some((n) => n?.type === 'newAct');
}

/**
 * Would this format offer act breaks for this script? It must be written in
 * acts (an outline with New Act, the element enabled) and the script must have
 * none yet.
 */
export function offersActBreaks(template, doc) {
  return !!actOutline(template) && template.rules.newAct?.enabled !== false && !hasActBreaks(doc);
}

/** A body act runs about this many minutes of screen time on television. */
const MINUTES_PER_ACT = 11;
const MAX_DEFAULT_ACTS = 5;

/**
 * Divide the scenes into the outline's acts.
 *
 * The opener and closer take one scene each, as a teaser and tag usually are;
 * the numbered acts share the rest, roughly eleven minutes of screen time
 * apiece (five for an hour drama, two for a sitcom), balanced by page count.
 * Every act gets at least one scene, and the writer adjusts any break before
 * anything is inserted.
 */
export function defaultActPlan(
  outline,
  script,
  pageTimeSeconds = 60,
) {
  const n = script.scenes.length;
  if (n === 0) return [{ name: outline.opener ?? numberedActName(outline, 1), startScene: 0 }];

  const useOpener = !!outline.opener && n >= 3;
  const useCloser = !!outline.closer && n >= (useOpener ? 4 : 3);
  const bodyStart = useOpener ? 1 : 0;
  const bodyEnd = useCloser ? n - 1 : n;
  const bodyScenes = script.scenes.slice(bodyStart, bodyEnd);
  const bodyPages = bodyScenes.reduce((sum, s) => sum + s.pages, 0);
  const minutes = (bodyPages * pageTimeSeconds) / 60;
  const bodyActs = Math.max(1, Math.min(MAX_DEFAULT_ACTS, bodyScenes.length, Math.round(minutes / MINUTES_PER_ACT)));

  const plan = [];
  if (useOpener) plan.push({ name: outline.opener, startScene: 0 });

  const target = bodyPages / bodyActs;
  let act = 1;
  let cumulative = 0;
  plan.push({ name: numberedActName(outline, act), startScene: bodyStart });
  for (let i = bodyStart; i < bodyEnd; i++) {
    const remainingActs = bodyActs - act;
    const remainingScenes = bodyEnd - i;
    // Open the next act once this one has its share of pages — or when the
    // scenes left are only just enough to give every later act one each.
    if (remainingActs > 0 && i > plan[plan.length - 1].startScene
      && (cumulative >= target * act - 0.001 || remainingScenes <= remainingActs)) {
      act++;
      plan.push({ name: numberedActName(outline, act), startScene: i });
    }
    cumulative += script.scenes[i].pages;
  }
  if (useCloser) plan.push({ name: outline.closer, startScene: n - 1 });
  return plan;
}

/** The name the next added act should take: the numbered act after the last one in the plan. */
export function nextActName(outline, plan) {
  let highest = 0;
  for (let n = 1; n <= 99; n++) {
    if (plan.some((e) => e.name === numberedActName(outline, n))) highest = n;
  }
  return numberedActName(outline, highest + 1);
}

/**
 * The plan with one more act, or null if no act has a scene to spare.
 *
 * The new act splits an act in half, so the plan stays valid without the
 * writer fixing the order first. It prefers the last act before the closer
 * (TAG) — where a new act naturally goes — and otherwise the longest act that
 * can be split. The opener and closer are never split. Acts with the format's
 * numbered names (ACT ONE, ACT TWO …) are then renumbered in order, so a new
 * act in the middle does not leave ACT THREE before ACT TWO; acts the writer
 * named themselves keep their names.
 */
export function addActToPlan(outline, plan, sceneCount) {
  if (!plan.length) return null;
  const last = plan.length - 1;
  const end = (i) => (i < last ? plan[i + 1].startScene : sceneCount);
  const size = (i) => end(i) - plan[i].startScene;
  const isOpener = (i) => plan.length > 1 && i === 0 && !!outline.opener && plan[0].name.trim() === outline.opener;
  const isCloser = (i) => plan.length > 1 && i === last && !!outline.closer && plan[last].name.trim() === outline.closer;

  const splittable = plan.map((_, i) => i).filter((i) => !isOpener(i) && !isCloser(i) && size(i) >= 2);
  if (!splittable.length) return null;
  const preferred = isCloser(last) ? last - 1 : last;
  const split = splittable.includes(preferred)
    ? preferred
    : splittable.reduce((best, i) => (size(i) >= size(best) ? i : best));

  const added = { name: '', startScene: plan[split].startScene + Math.floor(size(split) / 2) };
  const next = [...plan.slice(0, split + 1), added, ...plan.slice(split + 1)];

  // Renumber the numbered acts, the new one among them, from the first number used.
  const numberOf = (name) => {
    for (let n = 1; n <= 99; n++) if (name.trim() === numberedActName(outline, n)) return n;
    return null;
  };
  const numbers = plan.map((e) => numberOf(e.name)).filter((n) => n !== null);
  let n = numbers.length ? Math.min(...numbers) : 1;
  return next.map((e) => (e === added || numberOf(e.name) !== null ? { ...e, name: numberedActName(outline, n++) } : e));
}

/** Why a plan cannot be applied, or null if it can. */


export function validateActPlan(plan) {
  if (!plan.length) return 'empty';
  if (plan.some((e) => !e.name.trim())) return 'unnamed';
  for (let i = 1; i < plan.length; i++) {
    if (plan[i].startScene <= plan[i - 1].startScene) return 'order';
  }
  return null;
}

/** Nodes to insert before the top-level node at `index` (index = length: at the end). */


const marker = (type, text) => ({
  type, content: [{ type: 'text', text }],
});

/**
 * The New Act / End of Act markers for a plan, by top-level position. Acts
 * open on scene headings only; the first opens where the script starts, after
 * any title page, so a FADE IN: before the first scene falls inside it.
 */
export function buildActInsertions(
  doc,
  plan,
  outline,
  script = scriptScenes(doc),
) {
  if (validateActPlan(plan)) return [];
  const insertions = [];
  plan.forEach((entry, i) => {
    const nodes = [];
    if (i > 0) {
      const end = endOfActName(outline, plan[i - 1].name.trim());
      if (end) nodes.push(marker('endOfAct', end));
    }
    nodes.push(marker('newAct', entry.name.trim()));
    const index = i === 0 ? script.firstContentIndex : script.scenes[entry.startScene]?.nodeIndex;
    if (index === undefined) return;
    insertions.push({ index, nodes });
  });
  const lastEnd = endOfActName(outline, plan[plan.length - 1].name.trim());
  if (lastEnd) insertions.push({ index: (doc.content ?? []).length, nodes: [marker('endOfAct', lastEnd)] });
  return insertions;
}

/**
 * Insert a plan's act markers into the editor as a single transaction, so one
 * Undo removes them all and collaborators receive one change. Returns false if
 * nothing could be inserted.
 *
 * `basis` is the script the plan's scene numbers were counted in. Fixing
 * conflicts first can turn a line into a Scene Heading, which would shift every
 * scene after it; since it only changes line types, never the number of lines,
 * positions read from `basis` still hold. Without it, or if the line count
 * differs, the current script is used.
 */
export function insertActBreaks(editor, plan, outline, basis) {
  if (!editor || editor.isDestroyed) return false;
  const { state } = editor;
  const doc = state.doc;
  const json = basis && (basis.content ?? []).length === doc.childCount ? basis : doc.toJSON() ;
  const insertions = buildActInsertions(json, plan, outline);
  if (!insertions.length) return false;

  // Top-level index → document position.
  const offsets = [];
  let pos = 0;
  doc.forEach((child) => { offsets.push(pos); pos += child.nodeSize; });
  offsets.push(pos);

  const tr = state.tr;
  // Back to front, so earlier positions are unaffected by later inserts.
  for (const insertion of [...insertions].sort((a, b) => b.index - a.index)) {
    const at = offsets[Math.min(insertion.index, offsets.length - 1)];
    const nodes = insertion.nodes.map((n) => state.schema.nodeFromJSON(n));
    tr.insert(at, nodes);
  }
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr);
  return true;
}
