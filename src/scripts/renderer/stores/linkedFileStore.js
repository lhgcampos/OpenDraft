/**
 * What the app knows about files linked to scripts (issue #135), for the UI.
 *
 * The links themselves live in the project library (services/linkedFiles). This holds what
 * the status bar and project screen show — whether the last write reached the
 * file — and the one question the sync can need answered: the file and the
 * library copy both changed, so which one wins.
 */
import { create } from 'zustand';


const queue = [];

export const useLinkedFileStore = create((set, get) => ({
  byScript: {},
  setStatus: (scriptId, status) =>
    set((s) => {
      const next = { ...s.byScript };
      if (status) next[scriptId] = status;
      else delete next[scriptId];
      return { byScript: next };
    }),

  openScriptFile: null,
  setOpenScriptFile: (v) => set({ openScriptFile: v }),

  conflict: null,
  askConflict: (scriptTitle, path) =>
    new Promise((resolve) => {
      const entry = { scriptTitle, path, resolve };
      if (get().conflict) queue.push(entry);
      else set({ conflict: entry });
    }),
  answerConflict: (choice) => {
    const current = get().conflict;
    if (!current) return;
    set({ conflict: queue.shift() ?? null });
    current.resolve(choice);
  },
}));

/**
 * Whether auto-save applies to the document open in the editor.
 *
 * A file opened from disk follows the "files" setting: the writer opened
 * someone else's format to edit it, and an unasked rewrite can lose what that
 * format cannot hold. A library script follows the library setting — including
 * one saved to a file or a project folder, which the writer chose deliberately,
 * in the format they chose, and whose file is never overwritten when it was
 * changed elsewhere (services/linkedFiles).
 */
export function autoSaveAppliesToOpenDocument(
  settings,
  hasFileOrigin,
) {
  return hasFileOrigin ? settings.autoSaveFiles : settings.autoSaveLibrary;
}
