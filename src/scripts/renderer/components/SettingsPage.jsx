import { onlineServicesEnabled } from '../services/onlinePolicy.js';
import React, { useState, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGoBack } from '../hooks/useGoBack.js';
import { useSettingsStore } from '../stores/settingsStore.js';

import { showToast } from './Toast.jsx';
import { getApiBase } from '../config.js';
import BackupSettingsSection from './BackupSettingsSection.jsx';
import AddOnsSettingsSection, { addOnName, useAddOns } from './AddOnsSettingsSection.jsx';
import SaveSettingsSection from './SaveSettingsSection.jsx';
import VoiceProviderSettings from './VoiceProviderSettings.jsx';
import { isMacPlatform } from '../utils/shortcuts.js';
import ShortcutField from './ShortcutField.jsx';
import MacroSettingsSection from './MacroSettingsSection.jsx';
import SmartTypeSettingsSection from './SmartTypeSettingsSection.jsx';
import { isNativeApp } from '../services/platform.js';
import { t as translate } from '../i18n/index.js';
import { useLanguage } from '../i18n/useLanguage.js';
import { buildLanguageOptions } from './languageOptions.js';
import { LANGUAGES } from '../i18n/languages.js';

/**
 * The page is split into these panes, picked from the sidebar. The pane is
 * kept in the URL hash (/settings#saving) so a menu item can open the one it
 * means, and Back still leaves Settings in one step (the hash is replaced, not
 * pushed). The server addresses sit last, under Advanced: few writers ever
 * change them.
 */
const PANES = ['general', 'saving', 'writing', 'export', 'addons', 'advanced'] ;


// Older links that named a part of a pane rather than the pane itself.
const HASH_ALIASES = { macros: 'writing', smarttype: 'writing', backups: 'saving' };

function paneFromHash(hash) {
  const id = hash.replace(/^#/, '').toLowerCase();
  if ((PANES ).includes(id)) return id ;
  return HASH_ALIASES[id] ?? 'general';
}

const PANE_ICONS = {
  general: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4',
  saving: 'M5 4h11l3 3v13H5zM8 4v5h8V4M8 20v-6h8v6',
  writing: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  export: 'M7 9V4h10v5M6 18H4v-7h16v7h-2M7 14h10v6H7z',
  addons: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7',
  advanced: 'M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01',
};

const SettingsPage = () => {
  const { t } = useTranslation(['settings', 'common', 'menu']);
  const { preference: languagePreference, setLanguage } = useLanguage();
  const languageOptions = buildLanguageOptions((language) => t('language.system', { language }));
  const goBack = useGoBack();
  const location = useLocation();
  const navigate = useNavigate();
  const pane = paneFromHash(location.hash);
  const online = onlineServicesEnabled();
  const addOns = useAddOns();
  const [search, setSearch] = useState('');
  const paneRef = useRef(null);
  const {
    collabServerUrl, setCollabServerUrl,
    elementMenuOnEnter, setElementMenuOnEnter,
    autoMergeEdits, setAutoMergeEdits,
    printViaPdf, setPrintViaPdf,
    docxExactHighlights, setDocxExactHighlights,
    elementMenuShortcut, setElementMenuShortcut,
  } = useSettingsStore();

  // ── Local form state ──
  const [urlInput, setUrlInput] = useState(collabServerUrl);
  const [connectionStatus, setConnectionStatus] = useState('idle');

  // OpenDraft Cloud (HTTP backend) URL — distinct from the collab WebSocket
  // server. On Tauri custom schemes the same-origin default doesn't work, so
  // the user must point at a real backend (e.g. https://opendraft.duckdns.org/api).
  const CLOUD_API_KEY = 'opendraft:cloudApiUrl';
  const [cloudApiInput, setCloudApiInput] = useState(() => {
    try {
      const stored = localStorage.getItem(CLOUD_API_KEY);
      if (stored) return stored;
    } catch { /* ignore */ }
    // No stored value — pre-fill with the live default so users see the actual
    // server the app will hit, not just a faded placeholder. Show it as the
    // bare server root: `/api` is appended automatically (normalizeApiBase), so
    // both forms resolve to the same base, and the placeholder, the help text
    // above and this value should not disagree about which one to show.
    return getApiBase().replace(/\/api$/, '');
  });
  const [cloudApiStatus, setCloudApiStatus] = useState('idle');

  // ── URL handlers ──

  const handleSaveUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
      showToast(t('collabServer.urlInvalid'), 'error');
      return;
    }
    setCollabServerUrl(trimmed);
    showToast(t('collabServer.urlSaved'), 'success');
  };

  const handleSaveCloudApi = () => {
    const trimmed = cloudApiInput.trim().replace(/\/+$/, '');
    if (trimmed && !/^https?:\/\//.test(trimmed)) {
      showToast(t('cloud.urlInvalid'), 'error');
      return;
    }
    try {
      if (trimmed) localStorage.setItem(CLOUD_API_KEY, trimmed);
      else localStorage.removeItem(CLOUD_API_KEY);
      showToast(t('cloud.urlSaved'), 'success');
    } catch {
      showToast(t('cloud.saveFailed'), 'error');
    }
  };

  const handleTestCloudApi = async () => {
    const trimmed = cloudApiInput.trim().replace(/\/+$/, '');
    if (!trimmed) { setCloudApiStatus('fail'); return; }
    setCloudApiStatus('testing');
    try {
      // The Python backend exposes /api/demo-info even without auth, so it's a
      // safe reachability probe. Route through platformFetch so the same
      // mixed-content tunnel the real cloud calls use is exercised here —
      // otherwise the test passes/fails on a different code path than the
      // actual login/projects requests.
      const { platformFetch } = await import('../services/platform.js');
      const probe = trimmed.endsWith('/api') ? `${trimmed}/demo-info` : `${trimmed}/api/demo-info`;
      const res = await platformFetch(probe);
      setCloudApiStatus(res.ok ? 'ok' : 'fail');
    } catch {
      setCloudApiStatus('fail');
    }
    setTimeout(() => setCloudApiStatus('idle'), 3000);
  };

  const handleTestConnection = async () => {
    setConnectionStatus('testing');
    // Test the URL currently in the input field, not the last saved value
    try {
      const { platformFetch } = await import('../services/platform.js');
      const httpUrl = urlInput.trim().replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
      const res = await platformFetch(`${httpUrl}/health`);
      setConnectionStatus(res.ok ? 'ok' : 'fail');
      if (!res.ok) {
        showToast(t('collabServer.httpStatus', { status: res.status }), 'error');
      }
    } catch (err) {
      console.error('[SettingsPage] Test connection failed:', err);
      setConnectionStatus('fail');
      const msg = typeof err === 'string' ? err : (err?.message || String(err));
      showToast(t('collabServer.connectionError', { error: msg }), 'error');
    }
    setTimeout(() => setConnectionStatus('idle'), 5000);
  };

  const handleLanguageChange = async (value) => {
    try {
      // The Select hands back a string; only a known preference reaches setLanguage.
      const known = languageOptions.find((o) => o.value === value);
      if (!known) return;
      await setLanguage(known.value);
    } catch (err) {
      console.error('[SettingsPage] Changing the language failed:', err);
      showToast(t('language.failed'), 'error');
    }
  };

  const handleKeyDown = (e, action) => {
    if (e.key === 'Enter') action();
  };

  const paneLabel = {
    general: t('nav.general'),
    saving: t('nav.saving'),
    writing: t('nav.writing'),
    export: t('nav.export'),
    addons: t('addOns.title'),
    advanced: t('nav.advanced'),
  };
  const paneDescription = {
    general: t('nav.generalDesc'),
    saving: t('nav.savingDesc'),
    writing: t('nav.writingDesc'),
    export: t('nav.exportDesc'),
    addons: t('addOns.description'),
    advanced: t('nav.advancedDesc'),
  };
  // What the search box matches in each pane, beside its name: the headings and main labels inside it.
  const paneTerms = {
    general: [
      t('language.title'), t('editing.title'), t('editing.menuOnEnter'), t('editing.shortcut'),
    ],
    saving: [
      t('saving.title'), t('saving.library'), t('saving.every'), t('saving.projectFolders'), t('saving.newProjectsIn'),
      t('saving.projectsFolder'), t('saving.fileFormat'), translate('backup:backupSettings.title'),
      translate('backup:backupSettings.enable'), translate('backup:backupSettings.folder'),
      translate('backup:backupSettings.includeImages'), t('cloudSync.title'), t('cloudSync.autoMerge'),
    ],
    writing: [
      t('smartType.title'), t('smartType.fields.scenePrefixes.label'), t('smartType.fields.times.label'),
      t('smartType.fields.characterExtensions.label'), t('smartType.fields.transitions.label'),
      t('macros.title'), t('tableRead.title'), t('voice.provider'),
    ],
    export: [
      t('printing.title'), t('printing.viaPdf'),
      t('wordExport.title'), t('wordExport.exactHighlights'),
    ],
    addons: addOns.map(addOnName),
    advanced: [t('collabServer.title'), t('collabServer.serverUrl'), t('cloud.title'), t('cloud.apiUrl')],
  };
  // Add-ons is listed only when one is installed; its pane would be empty otherwise.
  const visiblePanes = PANES.filter((p) => {
    if (p === 'advanced') return online;
    return p !== 'addons' || addOns.length > 0;
  });
  const current = visiblePanes.includes(pane) ? pane : 'general';
  const query = search.trim().toLocaleLowerCase();
  const listedPanes = query
    ? visiblePanes.filter((p) => [paneLabel[p], paneDescription[p], ...paneTerms[p]]
      .some((text) => text.toLocaleLowerCase().includes(query)))
    : visiblePanes;

  const openPane = (next) => {
    navigate({ pathname: location.pathname, search: location.search, hash: next }, { replace: true });
    // Focus stays on the sidebar button, so the keyboard can carry on through
    // the list. On a narrow window the list sits above the pane, so bring the
    // pane into view instead of leaving it below the fold.
    if (window.matchMedia('(max-width: 760px)').matches) {
      requestAnimationFrame(() => paneRef.current?.scrollIntoView({ block: 'start' }));
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-header">
        <button className="settings-back-btn" onClick={goBack} title={t('page.back')}>
          &larr;
        </button>
        <h1>{t('page.title')}</h1>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('nav.label')}>
          <form className="settings-search" role="search" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
            <svg className="settings-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              name="settings-search"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              className="dialog-input settings-search-input"
              aria-label={t('nav.search')}
              placeholder={t('nav.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && listedPanes.length > 0) openPane(listedPanes[0]);
                else if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch(''); }
              }}
            />
          </form>
          {listedPanes.length === 0 ? (
            <p className="settings-nav-empty" role="status">{t('nav.noMatch', { query: search.trim() })}</p>
          ) : (
            <ul className="settings-nav-list">
              {listedPanes.map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    className="settings-nav-item"
                    aria-current={p === current ? 'page' : undefined}
                    onClick={() => openPane(p)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={PANE_ICONS[p]} />
                    </svg>
                    <span>{paneLabel[p]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className="settings-content" ref={paneRef}>
          <div className="settings-pane-head">
            <h2 className="settings-pane-title">{paneLabel[current]}</h2>
            <p className="settings-pane-desc">{paneDescription[current]}</p>
          </div>

          {current === 'general' && (
            <>
      {/* ── Interface language ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('language.title')}</h3>
                <p className="settings-section-desc">{t('language.description')}</p>

                <div className="settings-row">
                  <label id="settings-language-label">{t('language.title')}</label>
                </div>
                <div className="language-grid" role="radiogroup" aria-labelledby="settings-language-label">
                  {languageOptions.map((opt) => {
                    const selected = opt.value === languagePreference;
                    const english = LANGUAGES.find((l) => l.code === opt.value)?.englishName;
                    return (
                      // i18n-ignore: a language is listed under its own name, never translated
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`language-tile${selected ? ' selected' : ''}`}
                        lang={opt.lang}
                        dir={opt.dir}
                        onClick={() => { void handleLanguageChange(opt.value); }}
                      >
                        <span className="language-tile-name">{opt.label}</span>
                        {english && english !== opt.label && <span className="language-tile-sub" lang="en" dir="ltr">{english}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>

      {/* ── Editing ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('editing.title')}</h3>
                <p className="settings-section-desc">
                  {t('editing.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={elementMenuOnEnter}
                      onChange={(e) => setElementMenuOnEnter(e.target.checked)}
                    />{' '}
                    {t('editing.menuOnEnter')}
                  </label>
                  <div className="settings-hint">
                    {t('editing.menuOnEnterHint')}
                  </div>
                </div>

                <div className="settings-row">
                  <label htmlFor="element-menu-shortcut">{t('editing.shortcut')}</label>
                  <ShortcutField
                    id="element-menu-shortcut"
                    value={elementMenuShortcut}
                    onChange={setElementMenuShortcut}
                  />
                  <div className="settings-hint">
                    {isMacPlatform() ? t('editing.shortcutHintMac') : t('editing.shortcutHintOther')}
                  </div>
                </div>
              </section>
            </>
          )}


          {current === 'saving' && (
            <>
              <SaveSettingsSection />
              <BackupSettingsSection />

      {/* ── Syncing with the cloud: two-sided changes (docs/cloud-sync-merge.md) ── */}
              {online && <section className="settings-section">
                <h3 className="settings-section-title">{t('cloudSync.title')}</h3>
                <p className="settings-section-desc">
                  {t('cloudSync.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={autoMergeEdits}
                      onChange={(e) => setAutoMergeEdits(e.target.checked)}
                    />{' '}
                    {t('cloudSync.autoMerge')}
                  </label>
                  <div className="settings-hint">
                    {t('cloudSync.autoMergeHint')}
                  </div>
                </div>
              </section>}
            </>
          )}

          {current === 'writing' && (
            <>
              <SmartTypeSettingsSection />
              <MacroSettingsSection />
      {/* ── Table Read (issue #131) ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('tableRead.title')}</h3>
                <p className="settings-section-desc">
                  {isNativeApp() ? t('tableRead.descriptionDevice') : t('tableRead.descriptionComputer')}
                </p>
                {online && <VoiceProviderSettings />}
              </section>
            </>
          )}

          {current === 'export' && (
            <>
              <section className="settings-section">
                <h3 className="settings-section-title">{t('printing.title')}</h3>
                <p className="settings-section-desc">
                  {t('printing.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={printViaPdf}
                      onChange={(e) => setPrintViaPdf(e.target.checked)}
                    />{' '}
                    {t('printing.viaPdf')}
                  </label>
                  <div className="settings-hint">
                    {t('printing.viaPdfHint')}
                  </div>
                </div>
              </section>

      {/* ── Word export (#226) ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('wordExport.title')}</h3>
                <p className="settings-section-desc">
                  {t('wordExport.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={docxExactHighlights}
                      onChange={(e) => setDocxExactHighlights(e.target.checked)}
                    />{' '}
                    {t('wordExport.exactHighlights')}
                  </label>
                  <div className="settings-hint">
                    {t('wordExport.exactHighlightsHint')}
                  </div>
                </div>
              </section>
            </>
          )}

          {current === 'addons' && <AddOnsSettingsSection embedded />}

          {current === 'advanced' && (
            <>
              <div className="settings-demo-notice settings-advanced-note">{t('nav.advancedNote')}</div>
      {/* ── Collaboration Server URL ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('collabServer.title')}</h3>
                <p className="settings-section-desc">
                  <Trans ns="settings" i18nKey="collabServer.description" components={{ code: <code /> }} />
                </p>

                <div className="settings-row">
                  <label htmlFor="settings-collab-url">{t('collabServer.serverUrl')}</label>
                  <div className="settings-url-row">
                    <input
                      id="settings-collab-url"
                      className="dialog-input settings-url-input"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="wss://collab.open-draft.com"
                      onKeyDown={(e) => handleKeyDown(e, handleSaveUrl)}
                    />
                    <button className="dialog-btn dialog-btn-primary" onClick={handleSaveUrl}>
                      {t('common:save')}
                    </button>
                    <button
                      className="dialog-btn"
                      onClick={handleTestConnection}
                      disabled={connectionStatus === 'testing'}
                    >
                      {connectionStatus === 'testing' ? t('collabServer.testing') :
                        connectionStatus === 'ok' ? t('collabServer.connected') :
                          connectionStatus === 'fail' ? t('collabServer.failed') : t('collabServer.test')}
                    </button>
                  </div>
                  {connectionStatus === 'ok' && (
                    <div className="settings-status settings-status-ok">{t('collabServer.reachable')}</div>
                  )}
                  {connectionStatus === 'fail' && (
                    <div className="settings-status settings-status-fail">{t('collabServer.unreachable')}</div>
                  )}
                  {urlInput.startsWith('wss://') && (
                    <div className="settings-hint">{t('collabServer.tls')}</div>
                  )}
                  {urlInput.startsWith('ws://') && (
                    <div className="settings-hint">{t('collabServer.noEncryption')}</div>
                  )}
                </div>
              </section>

      {/* ── OpenDraft Cloud API URL ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('cloud.title')}</h3>
                <p className="settings-section-desc">
                  <Trans ns="settings" i18nKey="cloud.description" components={{ code: <code /> }} />
                </p>

                <div className="settings-row">
                  <label htmlFor="settings-cloud-url">{t('cloud.apiUrl')}</label>
                  <div className="settings-url-row">
                    <input
                      id="settings-cloud-url"
                      className="dialog-input settings-url-input"
                      value={cloudApiInput}
                      onChange={(e) => setCloudApiInput(e.target.value)}
                      placeholder="https://open-draft.com"
                      onKeyDown={(e) => handleKeyDown(e, handleSaveCloudApi)}
                    />
                    <button className="dialog-btn dialog-btn-primary" onClick={handleSaveCloudApi}>
                      {t('common:save')}
                    </button>
                    <button
                      className="dialog-btn"
                      onClick={handleTestCloudApi}
                      disabled={cloudApiStatus === 'testing'}
                    >
                      {cloudApiStatus === 'testing' ? t('collabServer.testing') :
                        cloudApiStatus === 'ok' ? t('cloud.reachable') :
                          cloudApiStatus === 'fail' ? t('collabServer.failed') : t('collabServer.test')}
                    </button>
                  </div>
                  {cloudApiStatus === 'ok' && (
                    <div className="settings-status settings-status-ok">{t('collabServer.reachable')}</div>
                  )}
                  {cloudApiStatus === 'fail' && (
                    <div className="settings-status settings-status-fail">{t('collabServer.unreachable')}</div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
