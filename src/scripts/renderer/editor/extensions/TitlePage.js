import { Node, mergeAttributes } from '@tiptap/core';
import { titlePageAlignment, titlePageStyleField, titlePageTextSize } from '../../utils/customTitlePage.js';


export const TitlePage = Node.create({
  name: 'titlePage',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      field: { default: 'title' },
      tpCustom: { default: false },
      tpAlign: { default: null },
      // Structured fields (stored on the title node with field='title')
      tpTitle: { default: '' },
      tpCredit: { default: '' },
      tpWrittenBy: { default: '' },
      tpBasedOn: { default: '' },
      tpDraft: { default: '' },
      tpDraftDate: { default: '' },
      tpContact: { default: '' },
      tpCopyright: { default: '' },
      tpWgaRegistration: { default: '' },
      tpNotes: { default: '' },
      tpTitleFontSize: { default: 12 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="title-page"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const field = node.attrs.field || 'title';
    const size = Number(node.attrs.tpTitleFontSize) || 12;
    const attrs = {
      'data-type': 'title-page',
      class: `screenplay-element title-page title-page-${titlePageStyleField(field)}`,
      'data-field': field,
    };
    // Apply a custom title font size (default 12pt is left to CSS).
    if (field === 'title' && size !== 12) attrs.style = `font-size: ${size}pt`;
    if (node.attrs.tpCustom) {
      const fontPt = titlePageTextSize(field, size);
      attrs.style = `text-align: ${titlePageAlignment(field, node.attrs.tpAlign)}; font-size: ${fontPt}pt; line-height: ${fontPt}pt`;
    }
    return ['div', mergeAttributes(HTMLAttributes, attrs), 0];
  },
});
