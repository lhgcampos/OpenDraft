// Separate entry for the browser regressions. esbuild shares the editor's
// React and state modules between this entry and the app under test.
export { default as React } from 'react';
export { createRoot } from 'react-dom/client';
export * as i18n from '../i18n/index.js';
export { showToast } from '../components/Toast.jsx';
export { ModalOverlay } from '../components/ModalOverlay.jsx';
export { pluginRegistry } from '../plugins/registry.js';
export { useEditorStore } from '../stores/editorStore.js';
export { useTableReadStore } from '../stores/tableReadStore.js';
export { registerModal, modalPortalContainer } from '../utils/modalAccessibility.js';
export { reviewPdfImport } from '../utils/pdfImportReview.js';
export { closeUndoGroup } from './fixtures/browserActions.js';
export { screenplay } from './fixtures/longScreenplay.mjs';
