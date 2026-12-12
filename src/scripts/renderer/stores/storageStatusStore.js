/**
 * Tracks runtime storage status so the UI can surface the fact that
 * The project library was unavailable and the app is now running on the file fallback.
 */

import { create } from 'zustand';


export const useStorageStatusStore = create((set) => ({
  mode: 'project-files',
  errorReason: null,
  acknowledged: false,
  setMode: (mode, errorReason = null) => set({ mode, errorReason, acknowledged: false }),
  acknowledge: () => set({ acknowledged: true }),
}));
