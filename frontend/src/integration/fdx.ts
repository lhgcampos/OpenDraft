import type { ScriptMeta } from '../services/api';
import { parseFDXFull } from '../utils/fdxParser';
import type { FDXDocumentFont } from '../utils/fdxExporter';
import { fdxMetadata } from '../utils/importScreenplay';
import { exportSavedScript } from '../utils/savedScriptExport';
import type { ScreenplayPayload } from './screenplay';

/** The file's global FDX font sits outside OpenDraft's saved document model. */
export interface ImportedFDX {
  payload: ScreenplayPayload;
  documentFont: FDXDocumentFont;
}

/** Convert XML without applying document settings to the current editor. */
export function importScreenplayFDX(xml: string): ImportedFDX {
  const parsed = parseFDXFull(xml);
  const size = Number(parsed.documentFont.size);
  const sceneNumbersVisible = parsed.doc.content?.some(node => node.type === 'sceneHeading' && Boolean(node.attrs?.sceneNumber));
  return {
    payload: {
      ...fdxMetadata(parsed),
      ...(sceneNumbersVisible ? { _sceneNumbersVisible: true } : {}),
      type: 'doc',
      content: parsed.doc.content ?? [],
    },
    documentFont: {
      family: parsed.documentFont.family || undefined,
      size: Number.isFinite(size) && size > 0 ? size : undefined,
    },
  };
}

/** Write XML using the same exporter as the desktop project library. */
export async function exportScreenplayFDX(meta: ScriptMeta, payload: ScreenplayPayload, documentFont?: FDXDocumentFont): Promise<string> {
  const { data } = await exportSavedScript(meta, payload, 'fdx', { fdxDocumentFont: documentFont });
  if (typeof data !== 'string') throw new Error('Expected FDX XML');
  return data;
}
