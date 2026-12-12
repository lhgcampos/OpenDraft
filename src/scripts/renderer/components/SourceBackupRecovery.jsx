import { getDesktop } from '../desktop/bridge.js';
import { useEffect, useId, useRef, useState } from 'react';
import { registerModal } from '../utils/modalAccessibility.js';
import { useTranslation } from 'react-i18next';
import { saveFile } from '../utils/fileOps.js';
import { formatDateTime } from '../i18n/format.js';


/** Raw source bytes, never an imported/reserialized document. */
export default function SourceBackupRecovery({ onClose }) {
  const { t } = useTranslation(['backup', 'common']);
  const descriptionId = useId();
  const dialog = useRef(null);
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const unregister = element ? registerModal(element) : () => {};
    getDesktop().listSourceBackups()
      .then(setEntries)
      .catch((e) => setError(String(e)));
    return unregister;
  }, []);
  async function recover(entry) {
    setBusy(true);
    setError('');
    try {
      const bytes = await getDesktop().readSourceBackup({
        name: entry.name,
      });
      const originalName = entry.originalName || entry.name.replace(/^\d+-\d+-/, '');
      await saveFile(bytes, originalName);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="external-save-review"
      style={{ maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }}
      aria-labelledby="source-backup-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id="source-backup-title">{t('sourceRecovery.title')}</h2>
      <p>{t('sourceRecovery.intro')}</p>
      {error && <p role="alert">{error}</p>}
      {!entries.length && (
        <p>{t('sourceRecovery.empty')}</p>
      )}
      <ul>
        {entries.map((entry, index) => (
          <li key={entry.name}>
            <button disabled={busy} style={{ maxWidth: '100%', overflowWrap: 'anywhere' }} aria-describedby={`${descriptionId}-${index}`} onClick={() => void recover(entry)}>
              {t('sourceRecovery.entry', { name: entry.originalName || entry.name.replace(/^\d+-\d+-/, ''), size: entry.size })}
            </button>
            <small id={`${descriptionId}-${index}`} style={{ display: 'block', overflowWrap: 'anywhere' }}>
              {entry.sourcePath && <span style={{ display: 'block' }}>{entry.sourcePath}</span>}
              {!!entry.modifiedAt && <time dateTime={new Date(entry.modifiedAt).toISOString()}>{formatDateTime(entry.modifiedAt, {
                year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
              })}</time>}
            </small>
          </li>
        ))}
      </ul>
      <button disabled={busy} onClick={onClose}>
        {t('common:close')}
      </button>
    </dialog>
  );
}
