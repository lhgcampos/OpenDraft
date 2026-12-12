import { t } from '../i18n/index.js';

export class ApiError extends Error {
  status;
  body;
  /** An error already presented by the operation that raised it. */
  handled;
  constructor(status, body, message, handled = false) {
    super(message);
    this.status = status;
    this.body = body;
    this.handled = handled;
  }
}

export const api = {};

export async function initStorage() {
  const { setCompat } = await import('./compat.js');
  // Load the local filesystem and project library only on desktop.
  const { isNativeApp } = await import('./platform.js');
  const { useStorageStatusStore } = await import('../stores/storageStatusStore.js');

  if (!isNativeApp()) {
    const { createFallbackStorage } = await import('./fallback-storage.js');
    Object.assign(api, createFallbackStorage());
    useStorageStatusStore.getState().setMode('browser-fixture');
    return;
  }

  try {
    // Fall back if desktop persistence cannot initialize.
    const { createLocalStorage } = await import('./local-storage.js');
    const localApi = await new Promise(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(
            'Desktop project library initialization timed out (15 s)'
          )),
          15_000,
        );
        createLocalStorage()
          .then((api) => { clearTimeout(timer); resolve(api); })
          .catch((err) => { clearTimeout(timer); reject(err); });
      },
    );
    // Swap every method on the existing `api` object so all call-sites pick
    // up the local implementation automatically.
    Object.assign(api, localApi);
    setCompat('storage', 'Storage', 'primary',
      'OpenDraft project files', 'File-based fallback (AppData)');
    useStorageStatusStore.getState().setMode('project-files');

    // ── Recovery: the project library is available, drain anything that landed in the file
    //    fallback during a previous degraded session.  Never overwrites —
    //    duplicate names get a `(recovered)` suffix.  Runs in the background
    //    so it doesn't block app startup.
    void (async () => {
      try {
        const { migrateFileFallbackToProjectLibrary } = await import('./file-fallback-recovery.js');
        const result = await migrateFileFallbackToProjectLibrary(localApi);
        if (!result) return;
        const { showToast } = await import('../components/Toast.jsx');
        const counts = [
          result.projects ? t('messages:fallbackImport.project', { count: result.projects }) : null,
          result.scripts ? t('messages:fallbackImport.script', { count: result.scripts }) : null,
          result.assets ? t('messages:fallbackImport.asset', { count: result.assets }) : null,
          result.templates ? t('messages:fallbackImport.template', { count: result.templates }) : null,
        ].filter(Boolean).join(', ');
        if (result.errors.length === 0 && counts) {
          showToast(t('messages:fallbackImport.imported', { counts }), 'success');
        } else if (result.errors.length > 0) {
          console.error('[recovery] errors:', result.errors);
          showToast(
            t('messages:fallbackImport.importedWithErrors', { counts: counts || t('messages:fallbackImport.nothing'), failed: result.errors.length }),
            'error',
          );
        }
      } catch (recoveryErr) {
        console.error('[recovery] migration crashed:', recoveryErr);
      }
    })();
  } catch (err) {
    // Desktop project library failed.  Drop to the file-based fallback (index in
    // localStorage, content in $APPDATA/file-fallback/) — this gives us a
    // sane degraded mode without hitting the localStorage 5 MB cap.
    const storageReason = err instanceof Error
      ? `${err.name}: ${err.message}`
      : String(err);
    console.error('Desktop project library initialization failed, falling back to file storage:', err);
    try {
      const { createFileFallbackStorage } = await import('./file-fallback-storage.js');
      const fallbackApi = await createFileFallbackStorage();
      Object.assign(api, fallbackApi);
      setCompat('storage', 'Storage', 'fallback',
        'OpenDraft project files', 'File-based fallback (AppData)',
        storageReason);
      useStorageStatusStore.getState().setMode('file-fallback', storageReason);
    } catch (fileErr) {
      // Even the file fallback couldn't initialise (fs plugin disabled,
      // app-data dir not writable).  Drop to localStorage so something
      // works, but flag it loudly via the dialog.
      console.error('File fallback init also failed, dropping to localStorage:', fileErr);
      const { createFallbackStorage } = await import('./fallback-storage.js');
      const fallbackApi = createFallbackStorage();
      Object.assign(api, fallbackApi);
      const reason = `${storageReason}\n\nFile fallback also failed: ${
        fileErr instanceof Error ? fileErr.message : String(fileErr)
      }`;
      setCompat('storage', 'Storage', 'fallback',
        'OpenDraft project files', 'localStorage (browser fallback)',
        reason);
      useStorageStatusStore.getState().setMode('localstorage-fallback', reason);
    }
  }
}
