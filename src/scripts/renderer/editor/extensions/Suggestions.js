/**
 * Suggest mode in the editor (editor/suggestions holds the logic).
 *
 * - The `suggestionInsert` and `suggestionDelete` marks. Neither is
 *   inclusive: typing beside a suggestion is not part of it unless the
 *   typist is suggesting too, in which case the edit is marked explicitly.
 * - The `suggestedSplit`, `suggestedJoin` and `suggestedType` attributes on
 *   every text element.
 * - A label beside a line that is suggested to join the one before, or to
 *   change type — the only suggestions with no text of their own to colour.
 * - While suggesting, every edit the writer makes is rewritten as suggestions
 *   before it is applied, by wrapping the view's dispatch. Remote changes,
 *   undo and this module's own transactions pass through untouched.
 */
import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { BOOKMARKABLE_TYPES } from '../../utils/bookmarks.js';
import { yUndoPluginKey } from 'y-prosemirror';
import { guardReviewUndo } from '../reviewUndo.js';
import { ALTERNATES_META } from '../alternates.js';
import {
  SUGGEST_FORMAT, isFormatStamp, SUGGEST_DELETE, SUGGEST_INSERT, SUGGESTED_JOIN, SUGGESTED_SPLIT, SUGGESTED_TYPE,
  discardOverriddenFormats, introducesFormatSuggestions, isHousekeeping, isLocalEdit, onlyGivesSceneIds, suggestTransaction,
} from '../suggestions.js';
import { t } from '../../i18n/index.js';
import { formatDateTime } from '../../i18n/format.js';

const when = (at) => {
  const n = Number(at);
  if (!n) return '';
  try {
    // Same fields toLocaleString() shows, in the interface language.
    return formatDateTime(n, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch { return ''; }
};

/** The author's stable id in a collaboration session (SuggestionStamp.uid). */
const uidAttribute = {
  default: null,
  parseHTML: (el) => el.getAttribute('data-suggestion-uid') || null,
  renderHTML: (a) => (a.uid ? { 'data-suggestion-uid': String(a.uid) } : {}),
};

export const SuggestionInsert = Mark.create({
  name: SUGGEST_INSERT,
  inclusive: false,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-suggestion-id'), renderHTML: (a) => ({ 'data-suggestion-id': a.id }) },
      by: { default: '', parseHTML: (el) => el.getAttribute('data-suggestion-by') || '', renderHTML: (a) => ({ 'data-suggestion-by': a.by }) },
      at: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-suggestion-at')) || 0, renderHTML: (a) => ({ 'data-suggestion-at': String(a.at || 0) }) },
      uid: uidAttribute,
    };
  },
  parseHTML() { return [{ tag: 'ins[data-suggestion-id]' }]; },
  renderHTML({ HTMLAttributes, mark }) {
    return ['ins', mergeAttributes(HTMLAttributes, {
      class: 'suggestion-insert',
      title: when(mark.attrs.at)
        ? t('messages:suggestions.insertedByAt', { name: mark.attrs.by || t('messages:suggestions.someone'), when: when(mark.attrs.at) })
        : t('messages:suggestions.insertedBy', { name: mark.attrs.by || t('messages:suggestions.someone') }),
    }), 0];
  },
});

export const SuggestionDelete = Mark.create({
  name: SUGGEST_DELETE,
  inclusive: false,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-suggestion-id'), renderHTML: (a) => ({ 'data-suggestion-id': a.id }) },
      by: { default: '', parseHTML: (el) => el.getAttribute('data-suggestion-by') || '', renderHTML: (a) => ({ 'data-suggestion-by': a.by }) },
      at: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-suggestion-at')) || 0, renderHTML: (a) => ({ 'data-suggestion-at': String(a.at || 0) }) },
      uid: uidAttribute,
    };
  },
  parseHTML() { return [{ tag: 'del[data-suggestion-id]' }]; },
  renderHTML({ HTMLAttributes, mark }) {
    return ['del', mergeAttributes(HTMLAttributes, {
      class: 'suggestion-delete',
      title: when(mark.attrs.at)
        ? t('messages:suggestions.deleteByAt', { name: mark.attrs.by || t('messages:suggestions.someoneCap'), when: when(mark.attrs.at) })
        : t('messages:suggestions.deleteBy', { name: mark.attrs.by || t('messages:suggestions.someoneCap') }),
    }), 0];
  },
});

/** Multiple independent style proposals can overlap without replacing one another. */
export const SuggestionFormat = Mark.create({
  name: SUGGEST_FORMAT,
  inclusive: false,
  excludes: '',
  addAttributes() {
    const defaults = {
      id: null,
      by: '',
      at: 0,
      uid: null,
      format: null,
      before: false,
      after: true,
    };
    return Object.fromEntries(
      Object.entries(defaults).map(([name, value]) => [
        name,
        {
          default: value,
          parseHTML: (el) => {
            try {
              const stamp = JSON.parse(el.getAttribute('data-suggestion-format') ?? 'null');
              return isFormatStamp(stamp) ? (stamp[name ] ?? value) : value;
            } catch {
              return value;
            }
          },
          renderHTML: () => ({}),
        },
      ]),
    );
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-suggestion-format]',
        getAttrs: (el) => {
          try {
            const stamp = JSON.parse(el.getAttribute('data-suggestion-format') ?? 'null');
            return isFormatStamp(stamp) ? stamp : false;
          } catch {
            return false;
          }
        },
      },
    ];
  },
  renderHTML({ mark }) {
    return [
      'span',
      {
        class: 'suggestion-format',
        'data-suggestion-format': JSON.stringify(mark.attrs),
        title: t(mark.attrs.after ? 'messages:suggestions.formatAdd' : 'messages:suggestions.formatRemove', { name: mark.attrs.by || t('messages:suggestions.someoneCap'), format: mark.attrs.format }),
      },
      0,
    ];
  },
});

/** A stamp as a data attribute, so copy and paste inside the editor keeps it. */
const stampAttribute = (attr, dataName) => ({
  default: null,
  keepOnSplit: false,
  parseHTML: (el) => {
    const raw = el.getAttribute(dataName);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  },
  renderHTML: (attributes) => {
    const v = attributes[attr] ;
    return v && typeof v === 'object' ? { [dataName]: JSON.stringify(v), [`${dataName}-by`]: v.by } : {};
  },
});

export const suggestionsPluginKey = new PluginKey('suggestions');

function label(text, title, kind) {
  const el = document.createElement('span');
  el.className = `suggestion-label suggestion-label--${kind}`;
  el.contentEditable = 'false';
  el.textContent = text;
  el.title = title;
  return el;
}

/** The element type's name for the writer, looked up when shown; an unknown type reads as its id. */
function typeName(type) {
  switch (type) {
    case 'sceneHeading': return t('messages:elements.sceneHeading');
    case 'action': return t('messages:elements.action');
    case 'character': return t('messages:elements.character');
    case 'dialogue': return t('messages:elements.dialogue');
    case 'parenthetical': return t('messages:elements.parenthetical');
    case 'transition': return t('messages:elements.transition');
    case 'general': return t('messages:elements.general');
    case 'shot': return t('messages:elements.shot');
    case 'lyrics': return t('messages:elements.lyrics');
    case 'newAct': return t('messages:elements.newAct');
    case 'endOfAct': return t('messages:elements.endOfAct');
    default: return type;
  }
}

/** Labels for the suggestions that have no text of their own. Exported for tests. */
export function buildSuggestionDecorations(doc) {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const join = node.attrs[SUGGESTED_JOIN] ;
    if (join && typeof join === 'object') {
      decorations.push(Decoration.widget(pos + 1, () => label(t('messages:suggestions.joinLabel'), t('messages:suggestions.joinTitle', { name: join.by || t('messages:suggestions.someoneCap') }), 'join'), {
        side: -1, ignoreSelection: true, key: `join-${join.id}`,
      }));
    }
    const type = node.attrs[SUGGESTED_TYPE] ;
    if (type && typeof type === 'object' && type.from) {
      decorations.push(Decoration.widget(pos + 1, () => label(t('messages:suggestions.wasType', { type: typeName(type.from) }), t('messages:suggestions.changeTitle', { name: type.by || t('messages:suggestions.someoneCap'), from: typeName(type.from), to: typeName(node.type.name) }), 'type'), {
        side: -1, ignoreSelection: true, key: `type-${type.id}-${type.from}-${node.type.name}`,
      }));
    }
    return false;
  });
  return decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}


export const Suggestions = Extension.create({
  name: 'suggestions',

  addOptions() {
    return { suggester: () => null, onBlocked: () => {}, dropHousekeeping: () => false, allowFormatting: () => true };
  },

  addStorage() {
    return { restoreUndo: () => {} };
  },

  addExtensions() {
    return [SuggestionInsert, SuggestionDelete, SuggestionFormat];
  },

  addGlobalAttributes() {
    return [{
      types: [...BOOKMARKABLE_TYPES],
      attributes: {
        [SUGGESTED_SPLIT]: stampAttribute(SUGGESTED_SPLIT, 'data-suggested-split'),
        [SUGGESTED_JOIN]: stampAttribute(SUGGESTED_JOIN, 'data-suggested-join'),
        [SUGGESTED_TYPE]: stampAttribute(SUGGESTED_TYPE, 'data-suggested-type'),
      },
    }];
  },

  onCreate() {
    const view = this.editor.view;
    const original = view.props.dispatchTransaction;
    if (!original) return;
    const options = this.options;
    const undoManager = yUndoPluginKey.getState(view.state)?.undoManager;
    if (undoManager) {
      this.storage.restoreUndo = guardReviewUndo(undoManager, options.allowFormatting, () => options.onBlocked('formatCompatibility'));
    }
    let formattingAllowed = options.allowFormatting();
    view.setProps({
      dispatchTransaction(tr) {
        const allowed = options.allowFormatting();
        if (allowed !== formattingAllowed) undoManager?.stopCapturing();
        formattingAllowed = allowed;
        if (options.dropHousekeeping() && isHousekeeping(tr) && !onlyGivesSceneIds(tr)) return;
        const me = options.suggester();
        // Adding, switching or dropping a version of a line or scene is not
        // something a suggestion can carry (editor/alternates): refused whole,
        // not half-applied.
        if (me && tr.getMeta(ALTERNATES_META) && isLocalEdit(tr)) {
          options.onBlocked('alternates');
          return;
        }
        const next = me && isLocalEdit(tr)
          ? suggestTransaction(view.state, tr, { ...me, onBlocked: options.onBlocked, allowFormatting: options.allowFormatting() })
          : discardOverriddenFormats(tr);
        if (!options.allowFormatting() && next.docChanged && !tr.getMeta('y-sync$') && introducesFormatSuggestions(next)) {
          options.onBlocked('formatCompatibility');
          return;
        }
        original.call(view, next);
      },
    });
  },

  onDestroy() {
    this.storage.restoreUndo?.();
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: suggestionsPluginKey,
        state: {
          init: (_c, state) => buildSuggestionDecorations(state.doc),
          apply: (tr, old) => (tr.docChanged ? buildSuggestionDecorations(tr.doc) : old),
        },
        props: { decorations: (state) => suggestionsPluginKey.getState(state) },
      }),
    ];
  },
});
