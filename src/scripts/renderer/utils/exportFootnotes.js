import { useAssetStore } from '../stores/assetStore.js';
import { useProjectStore } from '../stores/projectStore.js';
import { api } from '../services/api.js';
import { buildFootnotePlan, } from './footnotes.js';

export function buildExportFootnotePlan(
  doc,
  layout,
  notes,
  generalNotes = [],
) {
  try {
    const assets = useAssetStore.getState().assets;
    const projectId = useProjectStore.getState().currentProject?.id ?? null;
    return buildFootnotePlan(doc, layout, notes, {
      assets,
      assetUrl: (a) => (projectId ? api.getAssetUrl(projectId, a.id) : null),
    }, generalNotes);
  } catch (err) {
    // An export must never fail because the notes could not be read.
    console.warn('[footnotes] could not build the plan for export', err);
    return null;
  }
}
