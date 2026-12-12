import { onlineServicesEnabled } from '../services/onlinePolicy.js';
import React, { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGoBack } from '../hooks/useGoBack.js';
import { useSettingsStore } from '../stores/settingsStore.js';

import { showToast } from './Toast.jsx';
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
 * pushed).
 */
const PANES = ['general', 'saving', 'writing', 'export', 'addons'] ;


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
    elementMenuOnEnter, setElementMenuOnEnter,
    printViaPdf, setPrintViaPdf,
    docxExactHighlights, setDocxExactHighlights,
    elementMenuShortcut, setElementMenuShortcut,
  } = useSettingsStore();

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

  const paneLabel = {
    general: t('nav.general'),
    saving: t('nav.saving'),
    writing: t('nav.writing'),
    export: t('nav.export'),
    addons: t('addOns.title'),
  };
  const paneDescription = {
    general: t('nav.generalDesc'),
    saving: t('nav.savingDesc'),
    writing: t('nav.writingDesc'),
    export: t('nav.exportDesc'),
    addons: t('addOns.description'),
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
      translate('backup:backupSettings.includeImages'),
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
  };
  // Add-ons is listed only when one is installed; its pane would be empty otherwise.
  const visiblePanes = PANES.filter((p) => {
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

        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
