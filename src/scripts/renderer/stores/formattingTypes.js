/**
 * Where an element may be used inside an AV two-column body.
 *
 * The schema accepts every screenplay element in either cell — see
 * `AV_CELL_ELEMENT_IDS` in editor/extensions/AvBlock.ts — so this is a
 * *template* decision, not a structural one: it says which elements the
 * writer is OFFERED in a cell, and on which side.
 *
 * Splitting by side is how the two-column format is actually written, and how
 * WriterDuet's A/V template works: shots and staging go in the visual column,
 * the people talking go in the audio column. A template that wants neither
 * distinction uses 'both'.
 *
 * 'none' is the default, and is what every element in a plain screenplay
 * template has: an AV body inserted into a screenplay falls back to the four
 * built-in AV paragraph types, exactly as before this field existed.
 */


/**
 * The pseudo-element id for "a two-column AV body".
 *
 * It carries a rule like any other element so a template — and the Template
 * Editor's enable checkbox — decides whether the element menu offers it. It is
 * NOT a paragraph type: picking it inserts an `avBlock`, and its typography
 * fields are ignored (an AV body is a table; its cells carry the formatting).
 */
export const AV_BLOCK_RULE_ID = 'avBlock';

/** Formatting rules for a single element type within a template. */


/**
 * One-line explanations of the less obvious elements, shown as a tooltip on
 * desktop and on press-and-hold on touch.
 *
 * The wording comes from the user manual, which has always explained these —
 * it just never reached the place where the choice is actually made. A writer
 * had to discover by experiment what "General" was for (issue #77), and the
 * same is true of Shot, Cast List and Show/Episode.
 *
 * Only elements whose name does not explain them are listed; Action, Character
 * and Dialogue need no gloss.
 */
export const ELEMENT_DESCRIPTIONS = {
  general:
    'Full-width text with no screenplay formatting, and indentation you type is kept. '
    + 'For anything that does not fit another element — onscreen records, archival entries, notes.',
  shot: 'A specific camera shot or angle within the current scene.',
  lyrics: 'Sung dialogue. Set in italics and kept with the dialogue block.',
  castList: 'The list of characters appearing in a scene or episode.',
  showEpisode: 'The show or episode title, centred at the top of a television script.',
  newAct: 'Marks the start of an act. Television formats start a new page here.',
  endOfAct: 'Marks the end of an act.',
  parenthetical: 'A short direction to the actor, in brackets inside a dialogue block.',
  transition: 'How the film moves to the next scene — CUT TO:, DISSOLVE TO:.',
  sceneHeading: 'Where and when a scene takes place — INT./EXT., location, time of day.',
  section:
    'An outline heading, from Fountain\u2019s # Section. Structure only: it shows in the '
    + 'navigator but never on the printed page. Use New Act for an act break a reader should see.',
  note: 'An aside to yourself, kept in the file and left off the printed page.',
  [AV_BLOCK_RULE_ID]:
    'A two-column Audio/Video body — Video on the left, Audio on the right, one row per shot. '
    + 'Used for commercials, corporate video and documentary.',
};

/** The 13 built-in element type ids (matches ElementType union). */
export const BUILT_IN_ELEMENT_IDS = [
  'sceneHeading',
  'action',
  'character',
  'dialogue',
  'parenthetical',
  'transition',
  'general',
  'shot',
  'newAct',
  'endOfAct',
  'lyrics',
  'showEpisode',
  'castList',
  'section',
  'note',
] ;

/**
 * Map from built-in element id to the CSS class used in screenplay.css.
 * Custom elements use 'custom-element' with data-custom-type attribute.
 */
export const ELEMENT_CSS_CLASS = {
  sceneHeading: 'scene-heading',
  action: 'action',
  character: 'character',
  dialogue: 'dialogue',
  parenthetical: 'parenthetical',
  transition: 'transition',
  general: 'general',
  shot: 'shot',
  newAct: 'new-act',
  endOfAct: 'end-of-act',
  lyrics: 'lyrics',
  showEpisode: 'show-episode',
  castList: 'cast-list',
  section: 'section',
  note: 'note',
};

/** Sentinel ID for the industry standard template (never stored in DB). */
export const INDUSTRY_STANDARD_ID = '__industry_standard__';

/** Helper to create a default FormattingElementRule. */
export function createDefaultRule(
  id,
  label,
  isBuiltIn,
) {
  return {
    id,
    label,
    isBuiltIn,
    enabled: true,
    fontFamily: null,
    fontSize: null,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    textTransform: 'none',
    textColor: null,
    backgroundColor: null,
    textAlign: 'left',
    marginTop: 0,
    leftIndent: 1.50,
    rightIndent: 7.50,
    nextOnEnter: id,  // default: stay same type
    nextOnTab: null,
    placeholder: '',
    allowFormatOverride: true,
    avCell: 'none',
  };
}

// ── Title page elements ─────────────────────────────────────────────────────

/**
 * The title page's own elements, and why they are element types here at all.
 *
 * Final Draft does not give them any: inside a `.fdx` every title-page line is
 * `<Paragraph Type="General">`, positioned by alignment alone, which is why a
 * title page imported from one arrives as a run of General paragraphs. Fountain
 * goes the other way and names them — `Title:`, `Credit:`, `Author:`,
 * `Source:`, `Draft date:`, `Contact:`, `Copyright:`, `Notes:` — but only as
 * document metadata, with no formatting attached.
 *
 * OpenDraft already stores the semantic name on the node (`titlePage` with a
 * `field` attribute), so it has what Fountain has; what it lacked was any way
 * to say how each one should look. These ids give every field a template rule
 * of its own, so a writer can set the title in a display face at 24pt and leave
 * the contact block in Courier.
 *
 * The `titlePage:` prefix keeps them out of the element ids a document node can
 * take, so they can never be confused with a body element, and makes them easy
 * to keep out of the "change this paragraph to…" menus — a line of action is
 * not something you convert into a copyright notice.
 */
export const TITLE_PAGE_RULE_PREFIX = 'titlePage:';

/** Rule id for a title-page field, e.g. `title` → `titlePage:title`. */
export function titlePageRuleId(field) {
  return `${TITLE_PAGE_RULE_PREFIX}${field}`;
}

/** The field name back out of a rule id, or null if it isn't one. */
export function titlePageFieldOf(ruleId) {
  return ruleId.startsWith(TITLE_PAGE_RULE_PREFIX)
    ? ruleId.slice(TITLE_PAGE_RULE_PREFIX.length)
    : null;
}

export function isTitlePageRuleId(ruleId) {
  return ruleId.startsWith(TITLE_PAGE_RULE_PREFIX);
}

/**
 * The fields a title page is built from, in the order they appear on the page.
 *
 * `date` carries the notes block — the name is what `buildTitlePageBlocks` has
 * always written, and renaming it would orphan every saved document, so the
 * label carries the truth instead.
 */
export const TITLE_PAGE_ELEMENTS = [
  { field: 'title', label: 'Title Page — Title' },
  { field: 'author', label: 'Title Page — Credit & Author' },
  { field: 'draft', label: 'Title Page — Draft & Date' },
  { field: 'contact', label: 'Title Page — Contact' },
  { field: 'copyright', label: 'Title Page — Copyright' },
  { field: 'date', label: 'Title Page — Notes' },
];
