/**
 * Settings → Add-ons.
 *
 * Optional plugins the writer can turn on or off. The activation dialog shows
 * what the plugin does, what leaves the device, and its settings. Turning a
 * plugin off offers to delete its stored settings, such as an API key.
 *
 * The section is not shown at all when no add-on is installed.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ModalOverlay } from './ModalOverlay.jsx';
import { useTranslation } from 'react-i18next';
import { pluginRegistry, resolvePluginText, } from '../plugins/registry.js';
import { showToast } from './Toast.jsx';
import './AddOnsSettingsSection.css';


// What a plugin shows about itself: its own translation when it brought one, else its English text.
export const addOnName = (p) => resolvePluginText(p.nameKey, p.name);
const addOnDescription = (p) =>
  p.description ? resolvePluginText(p.descriptionKey, p.description) : undefined;
const addOnPrivacy = (p) =>
  p.privacy ? resolvePluginText(p.privacyKey, p.privacy) : undefined;

export function useAddOns() {
  useSyncExternalStore(pluginRegistry.subscribe, pluginRegistry.getRevision, pluginRegistry.getRevision);
  return pluginRegistry.getAddOns();
}

// ── Turn on / edit settings ──


const AddOnSettingsDialog = ({ plugin, mode, onClose }) => {
  const { t } = useTranslation(['settings', 'common']);
  const name = addOnName(plugin);
  const description = addOnDescription(plugin);
  const privacy = addOnPrivacy(plugin);
  const saveRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const Settings = plugin.settings;
  const registerSave = useCallback((fn) => { saveRef.current = fn; }, []);
  const titleId = `addon-dialog-title-${plugin.id}`;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (saveRef.current) {
        const ok = await saveRef.current();
        if (!ok) return; // the add-on shows its own message
      }
      if (mode === 'activate') {
        await pluginRegistry.enableAddOn(plugin.id);
        showToast(t('addOns.toastOn', { name }), 'success');
      } else {
        showToast(t('addOns.toastSettingsSaved', { name }), 'success');
      }
      onClose();
    } catch (err) {
      console.error(`[add-ons] ${plugin.id}: ${mode} failed`, err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box addon-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="dialog-header" id={titleId}>
          {mode === 'activate' ? t('addOns.turnOnTitle', { name }) : t('addOns.settingsTitle', { name })}
        </div>
        <div className="dialog-body">
          {mode === 'activate' && description && <p className="addon-dialog-desc">{description}</p>}
          {mode === 'activate' && (
            <div className="addon-privacy" role="note">
              <strong>{t('addOns.leavesDevice')}</strong>
              <p>{privacy || t('addOns.privacyUnknown')}</p>
            </div>
          )}
          {Settings && (
            <div className="addon-settings">
              <Settings mode={mode} registerSave={registerSave} />
            </div>
          )}
          {error && <p className="addon-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose} disabled={busy}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={confirm} disabled={busy}>
            {mode === 'activate' ? t('addOns.turnOn') : t('common:save')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

// ── Turn off ──

const AddOnDisableDialog = ({ plugin, onClose }) => {
  const { t } = useTranslation(['settings', 'common']);
  const name = addOnName(plugin);
  // Deleting what the add-on stored is the private choice, so it is the default.
  const [forget, setForget] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleId = `addon-off-title-${plugin.id}`;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const turnOff = async () => {
    setBusy(true);
    setError(null);
    try {
      await pluginRegistry.disableAddOn(plugin.id, { forgetSettings: forget });
      showToast(t('addOns.toastOff', { name }), 'info');
      onClose();
    } catch (err) {
      // disableAddOn has already turned it off; only its clean-up failed.
      console.error(`[add-ons] ${plugin.id}: turning off reported an error`, err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box addon-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="dialog-header" id={titleId}>{t('addOns.turnOffTitle', { name })}</div>
        <div className="dialog-body">
          <p className="addon-dialog-desc">
            {t('addOns.turnOffDesc')}
          </p>
          <label className="addon-forget">
            <input type="checkbox" checked={forget} onChange={(e) => setForget(e.target.checked)} disabled={busy} />{' '}
            {t('addOns.forget')}
          </label>
          {error && <p className="addon-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose} disabled={busy}>{error ? t('common:close') : t('common:cancel')}</button>
          {!error && <button className="dialog-primary" onClick={turnOff} disabled={busy}>{t('addOns.turnOff')}</button>}
        </div>
      </div>
    </ModalOverlay>
  );
};

// ── The section ──


/** `embedded`: the Settings page already heads this pane with the same title and description, so they are left out here. */
const AddOnsSettingsSection = ({ embedded = false }) => {
  const { t } = useTranslation(['settings', 'common']);
  const addOns = useAddOns();
  const [pending, setPending] = useState(null);
  const close = useCallback(() => setPending(null), []);

  if (addOns.length === 0) return null;

  return (
    <section className="settings-section" aria-label={embedded ? t('addOns.title') : undefined}>
      {!embedded && (
        <>
          <h3 className="settings-section-title">{t('addOns.title')}</h3>
          <p className="settings-section-desc">
            {t('addOns.description')}
          </p>
        </>
      )}

      <ul className="addon-list">
        {addOns.map((plugin) => {
          const on = pluginRegistry.isAddOnEnabled(plugin.id);
          // On by default, but it sends data off the device or has settings, so
          // only the writer can turn it on: recommend it rather than start it.
          const recommended = !on && pluginRegistry.isAddOnSuggested(plugin.id);
          const toggleId = `addon-toggle-${plugin.id}`;
          const hintId = `addon-recommended-${plugin.id}`;
          return (
            <li key={plugin.id} className="addon-item">
              <div className="addon-item-text">
                <label htmlFor={toggleId} className="addon-name">
                  {addOnName(plugin)} <span className="addon-version">{plugin.version}</span>
                  {recommended && <span className="addon-recommended">{t('addOns.recommended')}</span>}
                </label>
                {addOnDescription(plugin) && <div className="addon-desc">{addOnDescription(plugin)}</div>}
                {addOnPrivacy(plugin) && <div className="settings-hint">{addOnPrivacy(plugin)}</div>}
                {recommended && <div className="settings-hint" id={hintId}>{t('addOns.recommendedHint')}</div>}
              </div>
              <div className="addon-item-actions">
                {on && plugin.settings && (
                  <button className="dialog-btn" onClick={() => setPending({ kind: 'edit', plugin })}>
                    {t('addOns.settingsButton')}
                  </button>
                )}
                <label className="addon-switch">
                  <input
                    id={toggleId}
                    type="checkbox"
                    role="switch"
                    checked={on}
                    aria-checked={on}
                    aria-describedby={recommended ? hintId : undefined}
                    onChange={() => setPending({ kind: on ? 'disable' : 'activate', plugin })}
                  />{' '}
                  {on ? t('common:on') : t('common:off')}
                </label>
              </div>
            </li>
          );
        })}
      </ul>

      {pending?.kind === 'disable' && <AddOnDisableDialog plugin={pending.plugin} onClose={close} />}
      {(pending?.kind === 'activate' || pending?.kind === 'edit') && (
        <AddOnSettingsDialog plugin={pending.plugin} mode={pending.kind} onClose={close} />
      )}
    </section>
  );
};

export default AddOnsSettingsSection;
