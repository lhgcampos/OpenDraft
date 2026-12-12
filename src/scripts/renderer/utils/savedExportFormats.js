/**
 * The formats a project's saved scripts export to. Kept apart from the
 * exporters (utils/savedScriptExport) so the settings that name them do not
 * load the PDF and Final Draft writers at startup.
 */


export const SAVED_EXPORT_FORMATS = ['pdf', 'fdx', 'odraft'];
export const SAVED_EXPORT_EXTENSIONS = { pdf: 'pdf', fdx: 'fdx', odraft: 'odraft' };
/** Format names, as the apps that read them call them. */
// i18n-ignore: format and brand names
export const SAVED_EXPORT_LABELS = { pdf: 'PDF', fdx: 'Final Draft', odraft: 'OpenDraft' };
