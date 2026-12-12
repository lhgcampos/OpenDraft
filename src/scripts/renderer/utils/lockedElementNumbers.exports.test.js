import { format as formatTestName } from 'node:util';
import { setBrowserGlobal, restoreBrowserGlobals } from '../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
/** Verify stored-reference visibility consistently in the actual export paths. */
import { describe, it, mock } from 'node:test';
import { expect } from 'expect';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';


const saved = (() => ({ bytes: null  }))();
const drawn = (() => [])();
const actual1 = await import("./fileOps.js");
const replacement1 = await (() => ({
  saveFile: spies.fn(async (bytes) => {
    saved.bytes = bytes;
    return true;
  }),
}))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("./fileOps.js", { defaultExport: default1, namedExports: named1 });
const actual2 = {};
const replacement2 = await (() => ({
  default: class {
    setFont() {}
    getFont() {
      return { fontName: 'courier', fontStyle: 'normal' };
    }
    addFileToVFS() {}
    addFont() {}
    setFontSize() {}
    setLineWidth() {}
    line() {}
    rect() {}
    addPage() {}
    setPage() {}
    addImage() {}
    getTextWidth(text) {
      return text.length * 7.2;
    }
    text(text) {
      drawn.push(text);
    }
    output() {
      return new ArrayBuffer(0);
    }
  },
}))(async () => actual2);
mock.module("jspdf", { namedExports: { jsPDF: replacement2.default } });
const { DEFAULT_PAGE_LAYOUT } = await import("../stores/editorStore.js");

const { exportFDX } = await import("./fdxExporter.js");
const { exportDocx } = await import("./docxExporter.js");
const { exportPDF } = await import("./pdfExporter.js");
setBrowserGlobal('DOMParser', DOMParser);
const source = {
  type: 'doc',
  content: [
    {
      type: 'shot',
      attrs: { elementNumber: 'S7', elementNumberAutomatic: true },
      content: [{ type: 'text', text: 'CLOSE ON' }],
    },
    { type: 'action', content: [{ type: 'text', text: 'A quiet room.' }] },
  ],
};
describe('stored-reference export visibility', () => {
  for (const row of [undefined, false, true]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('uses the same visibility in PDF, DOCX and FDX (%s)').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (async (visible) => {
      const before = JSON.stringify(source);
      const options = visible === undefined ? undefined : { elementNumbersVisible: visible };
      drawn.length = 0;
      await exportPDF(source, 'References', DEFAULT_PAGE_LAYOUT, options);
      expect(drawn.includes('S7')).toBe(visible !== false);
      await exportDocx(source, 'References', DEFAULT_PAGE_LAYOUT, options);
      const zip = await JSZip.loadAsync(saved.bytes);
      const xml = await zip.file('word/document.xml').async('string');
      expect(xml.includes('S7')).toBe(visible !== false);
      const fdx = exportFDX(
        source,
        'References',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        options,
      );
      expect(fdx.includes('Number="S7"')).toBe(visible !== false);
      expect(JSON.stringify(source)).toBe(before);
    })(...values));
};
});
