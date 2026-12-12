/**
 * Tools → Analytics → Reports…
 *
 * The built-in production reports (utils/scriptReports) and any a plugin
 * registers, for the open script, in the shared ReportBrowser.
 */
import React, { useMemo } from 'react';

import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore.js';
import { pluginRegistry } from '../plugins/registry.js';
import { BUILT_IN_REPORTS } from '../utils/scriptReports.js';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore.js';
import { analyzeScriptHealth, healthOptionsForFormat } from '../utils/scriptHealth.js';
import { docJSON } from '../hooks/useEditorTransactions.js';
import { activeTimingOptions } from '../utils/scriptTiming.js';
import ReportBrowser, { } from './ReportBrowser.jsx';


const ReportsDialog = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const documentTitle = useEditorStore((s) => s.documentTitle);

  const choices = useMemo(() => {
    const editorDoc = editor?.state.doc;
    const doc = editorDoc ? docJSON(editorDoc) : { type: 'doc', content: [] };
    const builtIn = BUILT_IN_REPORTS.map((r) => ({
      key: `builtin:${r.id}`,
      label: r.label,
      description: r.description,
      build: () => {
        const s = useEditorStore.getState();
        const healthOptions = r.id === 'script-health'
          ? healthOptionsForFormat(useFormattingTemplateStore.getState().getActiveTemplate().rules, s.sceneNumbersVisible, s.notes) : undefined;
        return r.build({
          doc,
          characterProfiles: s.characterProfiles,
          tags: s.tags,
          tagCategories: s.tagCategories,
          timing: activeTimingOptions(s.pageLayout),
          notes: s.notes,
          generalNotes: s.generalNotes,
          healthFindings: healthOptions && editorDoc ? analyzeScriptHealth(editorDoc, healthOptions) : undefined,
          healthDialogueChecks: healthOptions?.dialogueChecks,
          shootingSchedule: s.shootingSchedule,
        });
      },
    }));
    const fromPlugins = pluginRegistry.getReports().map((r) => ({
      key: `plugin:${r.id}`,
      label: r.label,
      description: r.description,
      // Plugins may mutate their input. Never expose the shared document cache.
      build: () => r.build({ editor, doc: editorDoc?.toJSON() ?? { type: 'doc', content: [] }, title: useEditorStore.getState().documentTitle }),
    }));
    return [...builtIn, ...fromPlugins];
  }, [editor]);

  return (
    <ReportBrowser
      title={t('reports.title')}
      choices={choices}
      initial="builtin:scenes"
      sourceTitle={documentTitle}
      onClose={onClose}
    />
  );
};

export default ReportsDialog;
