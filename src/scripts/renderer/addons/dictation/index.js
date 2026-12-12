import { createElement } from 'react';
import { FaMicrophone } from 'react-icons/fa';

import { PLUGIN_PANEL_OPEN_EVENT } from '../../components/PluginPanelTabs.jsx';
import { t } from '../../i18n/index.js';
import { hidesOtherMobilePlatforms } from '../../services/platform.js';
import DictationPanel from './panel.jsx';
import DictationSettingsForm from './DictationSettingsForm.jsx';
import { forgetSettings } from './settings.js';
import { stopDictation } from './lifecycle.js';
import { disposeLocalRecognition } from './services/local.js';
const dictation = {
  id: 'dictation', version: '1.0.0', optIn: true,
  // Getters, so the text is looked up when it is shown and follows the interface language.
  get name() { return t('addons:dictation.plugin.name'); },
  get description() { return t('addons:dictation.plugin.description'); },
  // iOS and macOS get wording without Android in it — App Review rejects an
  // Apple build that names another mobile platform (guideline 2.3.10).
  get privacy() {
    return hidesOtherMobilePlatforms()
      ? t('addons:dictation.plugin.privacyApple')
      : t('addons:dictation.plugin.privacy');
  },
  settings: DictationSettingsForm,
  onDeactivate: ({ forgetSettings: forget }) => {
    stopDictation(); disposeLocalRecognition();
    if (forget) forgetSettings();
  },
  panels: [{ id: 'dictation-panel', slot: 'right-sidebar', get label() { return t('addons:dictation.plugin.name'); }, component: DictationPanel }],
  menuItems: [{
    id: 'dictation-open', section: 'Tools', get label() { return t('addons:dictation.plugin.menu'); }, icon: createElement(FaMicrophone), order: 10,
    disabled: ({ editor }) => !editor || !editor.isEditable,
    action: () => document.dispatchEvent(new CustomEvent(PLUGIN_PANEL_OPEN_EVENT, { detail: { panelId: 'dictation-panel' } })),
  }],
};
export default dictation;
