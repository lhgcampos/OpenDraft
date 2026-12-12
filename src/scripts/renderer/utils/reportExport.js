import { reportToCsv, reportToPdf } from './scriptReports.js';
import { sanitizeExportFilename } from './exportFilename.js';

/** Ask where to save the table and write it. False when the writer cancelled. */
export async function saveReport(table, kind, scriptTitle) {
  const { saveFile } = await import('./fileOps.js');
  // i18n-ignore: the file name is written to disk, so it stays as it always was
  const base = `${sanitizeExportFilename(scriptTitle || 'Untitled')} - ${table.title}`;
  return kind === 'csv'
    ? !!await saveFile(reportToCsv(table), `${base}.csv`, [{ name: 'CSV', extensions: ['csv'] }])
    : !!await saveFile(await reportToPdf(table, scriptTitle), `${base}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
}
