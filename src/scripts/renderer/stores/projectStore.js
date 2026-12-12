import { create } from 'zustand';

export const useProjectStore = create((set) => ({
  currentProject: null,
  currentScriptId: null,
  projects: [],
  scripts: [],
  versions: [],
  versionHistoryOpen: false,
  paragraphHistoryOpen: false,
  scriptReloadKey: 0,

  setCurrentProject: (project) => set({ currentProject: project }),
  setCurrentScriptId: (id) => set({ currentScriptId: id }),
  setProjects: (projects) => set({ projects }),
  setScripts: (scripts) => set({ scripts }),
  setVersions: (versions) => set({ versions }),
  setVersionHistoryOpen: (open) => set({ versionHistoryOpen: open }),
  setParagraphHistoryOpen: (open) => set({ paragraphHistoryOpen: open }),
  triggerScriptReload: () => set((state) => ({ scriptReloadKey: state.scriptReloadKey + 1 })),

}));
