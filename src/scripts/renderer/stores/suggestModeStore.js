/**
 * Whether the editor is suggesting rather than editing (editor/suggestions),
 * and the local suggestion state.
 */
import { create } from 'zustand';


export const useSuggestModeStore = create((set) => ({
  suggesting: false,
  formatSuggesting: true,
  setFormatSuggesting: (formatSuggesting) => set({ formatSuggesting }),
  locked: false,
  panelOpen: false,
  uid: null,
  setSuggesting: (on) => set((s) => ({ suggesting: s.locked ? true : on })),
  setLocked: (locked) => set({ locked, suggesting: locked }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setUid: (uid) => set({ uid }),
}));

export function suggestionAuthor() {
  return { by: 'You', uid: useSuggestModeStore.getState().uid };
}
