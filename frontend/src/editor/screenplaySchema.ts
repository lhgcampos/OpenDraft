import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import Strike from '@tiptap/extension-strike';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import TextAlign from '@tiptap/extension-text-align';
import type { ElementType } from '../stores/editorStore';
import { ScreenplayHardBreak, HardBreakLeafText } from './extensions/ScreenplayHardBreak';
import { InkAwareColor } from './extensions/InkAwareColor';
import { RevisionTextStyle } from './extensions/RevisionMark';
import FontFamily from './extensions/ScreenplayFontFamily';
import { PastedHighlight } from './extensions/PastedHighlight';
import { ScreenplayImage } from './extensions/ScreenplayImage';
import {
  SceneHeading, Action, Character, Dialogue, Parenthetical,
  Transition, General, Shot, NewAct, EndOfAct, Lyrics,
  Section, Note, ShowEpisode, CastList, FontSize, PasteFormatting,
  FormatOverride, CustomElement, DualDialogue, DualDialogueColumn, TitlePage,
  AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage,
} from './extensions';

export const screenplayElementTypes: ElementType[] = [
  'sceneHeading', 'action', 'character', 'dialogue', 'parenthetical',
  'transition', 'general', 'shot', 'newAct', 'endOfAct', 'lyrics',
  'showEpisode', 'castList', 'section', 'note',
];

// HardBreakLeafText must travel with ScreenplayHardBreak.
export const baseScreenplayExtensions = [
  Document, Text, ScreenplayHardBreak, HardBreakLeafText, Bold, Italic, Underline, Strike,
];

export const screenplayFormattingExtensions = [
  Subscript, Superscript, PastedHighlight.configure({ multicolor: true }),
  RevisionTextStyle, InkAwareColor, FontFamily, FontSize, PasteFormatting,
  FormatOverride, CustomElement, ScreenplayImage,
];

export const screenplayAlignment = TextAlign.configure({ types: [...screenplayElementTypes, 'customElement'] });

export const screenplayBlockExtensions = [
  SceneHeading, Action, Character, Dialogue, Parenthetical,
  Transition, General, Shot, NewAct, EndOfAct, Lyrics,
  Section, Note, ShowEpisode, CastList, DualDialogue, DualDialogueColumn, TitlePage,
  AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage,
];
