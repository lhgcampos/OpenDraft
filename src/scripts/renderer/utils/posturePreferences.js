import { getFoldState, isFoldableDevice } from './foldPosture.js';

/** Book posture reflows the page without replacing the writer's layout choice. */
export function currentZoomLayout(layout) {
  if (layout === 'phone' || (isFoldableDevice() && getFoldState().fold === 'book')) return 'phone';
  return layout === 'speed' ? 'speed' : 'page';
}


export function currentPostureKey() {
  return isFoldableDevice() ? (getFoldState().size === 'phone' ? 'folded' : 'open') : null;
}
export function migratePosturePreferences(saved) {
  if (saved.byPosture) return saved.byPosture;
  // A pre-existing explicit choice outranks either posture's defaults.
  const choices = { toolbarMode: saved.toolbarMode, viewLayout: saved.viewLayout };
  return { folded: { ...choices }, open: { ...choices } };
}
export function postureChoices(saved, key) {
  const choice = migratePosturePreferences(saved)?.[key];
  return {
    toolbarMode: choice?.toolbarMode ?? (key === 'folded' ? 'hidden' : 'compact'),
    viewLayout: choice?.viewLayout ?? (key === 'folded' ? 'phone' : 'page'),
  };
}
export function savePostureChoice(saved, key, patch) {
  const byPosture = migratePosturePreferences(saved);
  return { ...byPosture, [key]: { ...byPosture?.[key], ...patch } };
}
