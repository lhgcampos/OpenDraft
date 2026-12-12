/**
 * The Enter element menu offers exactly what the toolbar's element list
 * offers (discussion #183: a template's Sound Effect was in the toolbar but
 * missing from the menu).
 */
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { pickerElementTypes } from './elementPickerOrder.js';
import { scriptBodyElementRules } from './avCellElements.js';
import { createDefaultRule, isTitlePageRuleId } from '../stores/formattingTypes.js';

import { SYSTEM_TEMPLATE_LIST } from '../stores/formattingTemplateStore.js';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate.js';


function withCustom(base, id, label) {
  return { ...base, rules: { ...base.rules, [id]: createDefaultRule(id, label, false) } };
}

const toolbarIds = (t) =>
  scriptBodyElementRules(t, isTitlePageRuleId).map((r) => r.id).sort();

describe('pickerElementTypes', () => {
  it('offers the same elements as the toolbar list, for every built-in format', () => {
    for (const t of SYSTEM_TEMPLATE_LIST) {
      for (const at of ['action', 'character', 'sceneHeading'] ) {
        expect([...pickerElementTypes(t, at)].sort()).toEqual(toolbarIds(t));
      }
    }
  });

  it('includes a custom element, after the script elements and before the non-printing ones', () => {
    const t = withCustom(INDUSTRY_STANDARD_TEMPLATE, 'sfx-1', 'Sound Effect');
    const list = pickerElementTypes(t, 'action');
    expect([...list].sort()).toEqual(toolbarIds(t));
    const at = list.indexOf('sfx-1' );
    expect(at).toBeGreaterThan(list.indexOf('character'));
    expect(at).toBeLessThan(list.indexOf('section'));
    expect(list[0]).toBe('action'); // the usual context order is kept
  });

  it('puts the custom element first on a line that already is one', () => {
    const t = withCustom(INDUSTRY_STANDARD_TEMPLATE, 'sfx-1', 'Sound Effect');
    expect(pickerElementTypes(t, 'sfx-1' )[0]).toBe('sfx-1');
  });

  it('leaves out a disabled custom element, as the toolbar does', () => {
    const t = withCustom(INDUSTRY_STANDARD_TEMPLATE, 'sfx-1', 'Sound Effect');
    t.rules['sfx-1'] = { ...t.rules['sfx-1'], enabled: false };
    expect(pickerElementTypes(t, 'action')).not.toContain('sfx-1');
  });
});
