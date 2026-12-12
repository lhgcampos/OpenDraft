import { TextSelection } from '@tiptap/pm/state';


import { AV_BLOCK_RULE_ID } from '../stores/formattingTypes.js';
import { isInlineNumbering, numberingRulesOf } from '../utils/elementNumbers.js';
import { elementIdOf } from '../utils/pageBreaks.js';

/**
 * Handle Enter on an empty, inline-numbered heading: add the element that
 * follows it below and put the cursor there. False — nothing dispatched — for
 * every other line, so the caller's own Enter handling runs.
 */
export function enterFromNumberedHeading(
  state,
  dispatch,
  rules,
  numbersVisible,
) {
  if (!numbersVisible) return false;
  const { $from, empty } = state.selection;
  if (!empty) return false;
  const node = $from.parent;
  if (!node.isTextblock || node.textContent.trim() !== '') return false;

  const id = elementIdOf({ type: node.type.name, attrs: node.attrs });
  if (!isInlineNumbering(numberingRulesOf(rules)[id])) return false;

  const nextId = rules[id].nextOnEnter;
  const nextRule = rules[nextId];
  if (!nextId || nextId === AV_BLOCK_RULE_ID) return false;

  const { schema } = state;
  let next;
  if (schema.nodes[nextId] && nextId !== 'customElement') {
    next = schema.nodes[nextId].createAndFill();
  } else if (nextRule) {
    next = schema.nodes.customElement?.createAndFill({ customTypeId: nextId, customLabel: nextRule.label });
  }
  if (!next || !next.isTextblock) return false;

  try {
    const after = $from.after($from.depth);
    const tr = state.tr.insert(after, next);
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
    dispatch?.(tr.scrollIntoView());
    return true;
  } catch (err) {
    // A container that does not take the next element here (a dual-dialogue
    // column, say): leave Enter to the caller rather than lose the keystroke.
    console.warn('[numberedHeadingEnter] could not add the next element', err);
    return false;
  }
}
