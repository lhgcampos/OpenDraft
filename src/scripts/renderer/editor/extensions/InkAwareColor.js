/**
 * TipTap's Color, plus a `data-ink="dark"` hint on text whose colour is
 * (near) black.
 *
 * Pasted text and the colour picker both leave explicit `color: #000000` on
 * runs. On white paper that is the same as no colour; on a dark page (View →
 * Theme → Dark Pages) it is black on near-black. The hint lets screenplay.css
 * hand such runs the page's ink instead. Only the rendered DOM changes — the
 * stored colour, and so every export, is exactly what the writer chose.
 */
import { Color } from '@tiptap/extension-color';
import { isNearBlack } from '../../utils/inkColor.js';


export const InkAwareColor = Color.extend({
  addGlobalAttributes() {
    const parent = (this.parent?.() ?? []) ;
    return parent.map((group) => {
      const spec = group.attributes.color;
      if (!spec?.renderHTML) return group;
      const base = spec.renderHTML;
      return {
        ...group,
        attributes: {
          ...group.attributes,
          color: {
            ...spec,
            renderHTML: (attributes) => {
              const out = base(attributes) ?? {};
              return typeof attributes.color === 'string' && isNearBlack(attributes.color)
                ? { ...out, 'data-ink': 'dark' }
                : out;
            },
          },
        },
      };
    });
  },
});
