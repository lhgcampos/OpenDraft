import { DEFAULT_PAGE_LAYOUT, useEditorStore, } from '../stores/editorStore.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import { templateForSavedContent } from '../stores/formattingTemplateStore.js';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate.js';
import { withoutSuggestionsJSON } from '../editor/suggestions.js';
import { labelSavedContent } from './elementNumbers.js';
import { resolveSceneHeadingSpaceBefore } from './elementSpacing.js';
import { readRevisionState } from './revisionState.js';
import { buildExportFootnotePlan } from './exportFootnotes.js';
import { normalizePluginData } from './pluginData.js';
import { renderPDF } from './pdfExporter.js';
import { exportFDX, } from './fdxExporter.js';
import { serializeOdraft } from './odraftFormat.js';
import { sanitizeExportFilename } from './exportFilename.js';
import { READING_COPY, recipientWatermark } from './readingCopy.js';


export { SAVED_EXPORT_EXTENSIONS, SAVED_EXPORT_FORMATS, SAVED_EXPORT_LABELS, } from './savedExportFormats.js';

/** How a PDF is printed for someone else; the other formats carry the script whole. */


/** A saved value that may be stored as JSON text or as the object itself. */
function parsed(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try { return JSON.parse(value) ; } catch { return fallback; }
  }
  return value ;
}

/** The script's own page layout, or the default for one saved without one. */
export function savedPageLayout(content) {
  return { ...DEFAULT_PAGE_LAYOUT, ...parsed(content._pageLayout, {}) };
}

/** A saved script in one format, laid out by its own settings. */
export async function exportSavedScript(
  meta,
  saved,
  format,
  options = {},
) {
  if (format === 'odraft') return { data: serializeOdraft(meta, saved) };

  // Pending suggestions stay out of every file but .odraft (editor/suggestions).
  const content = { ...saved, ...(withoutSuggestionsJSON(saved ) ) };
  const doc = labelSavedContent(content , content);
  const title = meta.title || 'Untitled'; // i18n-ignore: becomes the exported file's name
  const layout = savedPageLayout(content);
  const template = templateForSavedContent(content) ?? INDUSTRY_STANDARD_TEMPLATE;
  const revisions = readRevisionState(content);
  const notes = parsed(content._notes, []);
  const generalNotes = parsed(content._generalNotes, []);
  const footnotes = buildExportFootnotePlan(doc, layout, notes, generalNotes);
  const { fontFamily: documentFont, fontSize } = useEditorStore.getState();
  // Shown only when the script turned them on, the same for every format, as
  // the editor does for a script that never set it.
  const sceneNumbersVisible = content._sceneNumbersVisible === true;

  if (format === 'fdx') {
    const data = exportFDX(
      doc, title,
      parsed(content._characterProfiles, []),
      parsed(content._tagCategories, undefined),
      parsed(content._tags, []),
      parsed(content._beats, []),
      parsed(content._beatColumns, []),
      layout, options.fdxDocumentFont ?? { family: documentFont, size: fontSize }, footnotes,
      { mode: revisions.revisionMode, color: revisions.revisionColor, settings: revisions.revisionSettings },
      {
        sceneNumbersVisible,
        elementNumbersVisible: content._elementNumbersVisible !== false,
        pluginData: normalizePluginData(content._pluginData),
        template,
      },
    );
    return { data };
  }

  const { bytes, warning } = await renderPDF(doc, title, layout, {
    template,
    sceneHeadingSpaceBefore: resolveSceneHeadingSpaceBefore(content),
    sceneNumbersVisible,
    elementNumbersVisible: content._elementNumbersVisible !== false,
    documentTitle: title,
    documentFont,
    revisionColor: revisions.revisionMode ? revisions.revisionColor : '',
    revisionSettings: revisions.revisionSettings,
    colorRevisedPages: revisions.revisionSettings.colorPages,
    footnotes,
    includeTitlePage: useEditorStore.getState().includeTitlePageInOutput,
    // The writer's last answer in File → Export → PDF (#226).
    textColors: useSettingsStore.getState().pdfTextColors,
    ...(options.readingCopy ? READING_COPY : {}),
    watermark: recipientWatermark(options.watermark ?? ''),
  });
  return { data: bytes, warning };
}

/**
 * File names for several scripts in one archive: each script's title, made
 * unique where two share one ("Pilot.pdf", "Pilot (2).pdf").
 */
export function uniqueFileNames(titles, extension) {
  const used = new Set();
  return titles.map((title) => {
    const base = sanitizeExportFilename(title || 'Untitled'); // i18n-ignore: written to disk
    let name = `${base}.${extension}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).${extension}`;
    used.add(name.toLowerCase());
    return name;
  });
}
