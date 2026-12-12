/**
 * What the Table Read panel shows (issue #131): the lines of the script, which
 * one is being read, and the word the voice is on. The player in
 * services/tts/player.ts drives it; the panel and the editor highlight read it.
 */
import { create } from 'zustand';
import { useEditorStore } from './editorStore.js';


export const useTableReadStore = create((set) => ({
  open: false,
  status: 'idle',
  error: null,
  needsProvider: false,
  lines: [],
  current: 0,
  word: null,
  engineKind: null,
  engineLabel: '',
  voices: [],
  casting: {},

  setOpen: (open) => set({ open }),
  openTableRead: () => {
    const editors = useEditorStore.getState();
    // Table Read docks under the script, so every view that replaces the
    // script has to close first — the Outline, Statistics and the Beat Board
    // all hide it. The menu used to guard only against the Outline.
    if (editors.outlineOpen) editors.toggleOutline();
    if (editors.statisticsOpen) editors.setStatisticsOpen(false);
    if (editors.beatBoardOpen) editors.toggleBeatBoard();
    set({ open: true });
  },
  setNeedsProvider: (v) => set({ needsProvider: v }),
  patch: (p) => set(p),
}));

/** Key under which the narrator's voice is kept in `casting`. */
export const NARRATOR_KEY = '';
