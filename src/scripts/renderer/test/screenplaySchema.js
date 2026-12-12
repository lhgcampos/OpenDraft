/**
 * A real ProseMirror schema for tests, built from the actual screenplay
 * extensions.
 *
 * The Node runner (no DOM), so this deliberately excludes
 * extensions that reach outside the schema:
 *   - `ScreenplayImage` pulls in `services/api` → `authedFetch` → Tauri/`window`
 *   - `Grammar` / `SpellCheck` pull in stores and the spellchecker singleton
 * None of them affect inline text extraction, which is what these tests cover.
 *
 * Shared schema fixture for the editor tests.
 */
import { getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import Strike from '@tiptap/extension-strike';


import { ScreenplayHardBreak, HardBreakLeafText } from '../editor/extensions/ScreenplayHardBreak.js';
import { ScriptNoteMark } from '../editor/extensions/ScriptNoteMark.js';
import { TagMark } from '../editor/extensions/TagMark.js';
import { PastedHighlight } from '../editor/extensions/PastedHighlight.js';
import {
  SceneHeading, Action, Character, Dialogue, Parenthetical, Transition,
  General, Shot, NewAct, EndOfAct, Lyrics, ShowEpisode, CastList,
  Section, Note,
  TitlePage, CustomElement,
  DualDialogue, DualDialogueColumn,
  AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage,
  StartsNewPage, Bookmark, Alternates, Suggestions,
} from '../editor/extensions/index.js';

/** The extensions `testSchema` is built from, for a test that needs one more. */
export const testExtensions = [
  Document.extend({ content: 'block+' }),
  Text,
  ScreenplayHardBreak,
  HardBreakLeafText,
  Bold, Italic, Underline, Strike,
  SceneHeading, Action, Character, Dialogue, Parenthetical, Transition,
  General, Shot, NewAct, EndOfAct, Lyrics, ShowEpisode, CastList,
  Section, Note,
  TitlePage, CustomElement,
  DualDialogue, DualDialogueColumn,
  AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage,
  StartsNewPage,
  Bookmark,
  Alternates,
  Suggestions,
  ScriptNoteMark,
  TagMark,
  // Configured as the editor configures it: without `multicolor` the mark
  // carries no colour at all. It is here because a script note's own colour
  // used to be re-read through its parse rule — see editor/scriptNoteMarks.
  PastedHighlight.configure({ multicolor: true }),
];

export const testSchema = getSchema(testExtensions);

/** A hard break, for use in the `block()` builder. */
export const BR = { type: 'hardBreak' } ;


/** `block('action', 'Line one', BR, 'Line two')` */
export function block(type, ...parts) {
  return {
    type,
    content: parts.map((p) => (typeof p === 'string' ? { type: 'text', text: p } : p)),
  };
}

/** A mark by name, optionally with attributes. */


/** A block with marks applied to its (single) text run. */
export function marked(type, text, ...marks) {
  return {
    type,
    content: [{
      type: 'text',
      text,
      marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)),
    }],
  };
}

export function doc(...blocks) {
  return { type: 'doc', content: blocks };
}

/** Build a live ProseMirror node from the JSON above. */
export function pmDoc(json) {
  return testSchema.nodeFromJSON(json);
}
