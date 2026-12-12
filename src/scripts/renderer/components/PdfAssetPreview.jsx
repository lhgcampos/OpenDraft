import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bundledAssetUrl } from '../buildEnvironment.js';
import { formatNumber } from '../i18n/format.js';
import { assetBytesReader } from '../services/snapshotAssets.js';
import { saveFile } from '../utils/fileOps.js';
import { loadPdfjs } from '../utils/pdfDocument.js';

const MAX_CANVAS_SIZE = 1800;

export default function PdfAssetPreview({ asset, projectId }) {
  const { t } = useTranslation(['tools', 'common', 'messages', 'menu']);
  const canvas = useRef(null);
  const [bytes, setBytes] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [renderedPage, setRenderedPage] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [failedPage, setFailedPage] = useState(0);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let active = true;
    let task;
    const read = async () => {
      const contents = await assetBytesReader()(projectId, asset.id);
      if (!active) return;
      setBytes(contents);
      const pdfjs = await loadPdfjs();
      if (!active) return;
      // The worker takes ownership of the preview buffer. Keep the original
      // bytes available for Download.
      task = pdfjs.getDocument({
        data: contents.slice(),
        cMapUrl: bundledAssetUrl('assets/pdf/cmaps/'),
        cMapPacked: true,
        standardFontDataUrl: bundledAssetUrl('assets/pdf/standard_fonts/'),
        wasmUrl: bundledAssetUrl('assets/pdf/wasm/'),
        isEvalSupported: false,
        verbosity: 0,
      });
      const document = await task.promise;
      if (active) setPdf(document);
    };
    read().catch(error => {
      if (!active) return;
      setLoadError(error.name === 'PasswordException' ? 'messages:import.pdfPassword' : 'messages:import.pdfUnreadable');
    });
    return () => {
      active = false;
      void task?.destroy().catch(() => {});
    };
  }, [asset.id, projectId]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const surface = canvas.current;
    let active = true;
    let render;
    let page;
    const draw = async () => {
      page = await pdf.getPage(pageNumber);
      if (!active) return;
      const { width, height } = page.getViewport({ scale: 1 });
      const scale = Math.min(2, MAX_CANVAS_SIZE / Math.max(width, height));
      const viewport = page.getViewport({ scale });
      surface.width = Math.ceil(viewport.width);
      surface.height = Math.ceil(viewport.height);
      render = page.render({ canvas: surface, viewport });
      await render.promise;
      if (active) {
        setRenderedPage(pageNumber);
        setFailedPage(0);
      }
    };
    draw().catch(() => {
      if (active) setFailedPage(pageNumber);
    }).finally(() => page?.cleanup());
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, pageNumber]);

  const download = async () => {
    if (!bytes) return;
    setSaveError('');
    try {
      await saveFile(bytes, asset.original_name, [{ name: 'PDF', extensions: ['pdf'] }]);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
  };
  const error = loadError || (failedPage === pageNumber ? 'messages:import.pdfUnreadable' : '');
  const loading = !error && renderedPage !== pageNumber;

  return (
    <div className="asset-viewer-pdf">
      <div className="asset-viewer-pdf-actions">
        {pdf?.numPages > 1 && (
          <>
            <button type="button" className="dialog-btn" disabled={pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)}>
              {t('common:previous')}
            </button>
            <span aria-live="polite">{formatNumber(pageNumber)} / {formatNumber(pdf.numPages)}</span>
            <button type="button" className="dialog-btn" disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber(pageNumber + 1)}>
              {t('common:next')}
            </button>
          </>
        )}
        <button type="button" className="dialog-btn" disabled={!bytes} onClick={() => void download()}>
          {t('tools:assetViewer.download')}
        </button>
      </div>
      {saveError && <p role="alert">{t('menu:toasts.exportFailed', { message: saveError })}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {loading && <p role="status">{t('tools:assetViewer.loading')}</p>}
      <canvas ref={canvas} role="img" aria-label={asset.original_name} hidden={Boolean(error) || loading} />
    </div>
  );
}
