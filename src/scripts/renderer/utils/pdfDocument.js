import { bundledAssetUrl } from '../buildEnvironment.js';

/** Use the bundled PDF.js worker in the renderer and the in-process worker in Node. */
export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof document !== 'undefined' && typeof Worker !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = bundledAssetUrl('assets/pdf.worker.min.mjs');
  }
  return pdfjs;
}
