/**
 * Whether the editor is suggesting rather than editing (editor/suggestions),
 * and as whom.
 *
 * An editor turns it on and off for themselves (Tools ▸ Suggest Changes). A
 * collaborator invited to suggest has it on and cannot turn it off — the collab
 * server holds them to it as well (collab-server/src/services/suggestionGuard).
 */
import { create } from 'zustand';
import { currentNoteAuthor } from './editorStore.js';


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

/**
 * Who suggestions made here are signed by: the name notes are signed with —
 * the collaboration session name, else the account's, else a plain "You" —
 * and, in a session, this window's id there. The collab server checks a
 * suggester signs with their own.
 */
export function suggestionAuthor() {
  return { by: currentNoteAuthor() || 'You', uid: useSuggestModeStore.getState().uid };
}
