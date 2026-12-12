import { create } from 'zustand';

import { useSettingsStore } from './settingsStore.js';

/**
 * Origin of the currently-open script:
 *   'local' — stored on this device (project files on desktop, or the Python
 *             backend when running as a plain web app without sign-in).
 *   'cloud' — stored on the OpenDraft server for the signed-in user. All
 *             reads/writes for this script go over HTTP, even on desktop.
 * The editor routes save/load through scriptApi.ts which picks the right
 * implementation based on this value.
 */


/**
 * Cloud-script markers are scoped per user: `opendraft:cloudScripts:<userId>`.
 * When a different user signs in on the same device they must not see the
 * previous user's cloud files flagged in the UI — cloud storage is per-account.
 * Anonymous browsing uses the reserved "anonymous" bucket (never populated
 * since cloud operations require sign-in, but kept to avoid a null key).
 */
const CLOUD_SCRIPTS_PREFIX = 'opendraft:cloudScripts:';
const CLOUD_PROJECTS_PREFIX = 'opendraft:cloudProjects:';

function userBucket() {
  const uid = useSettingsStore.getState().collabAuth.user?.id;
  return uid || 'anonymous';
}

function loadCloudKeys(userId) {
  try {
    const raw = localStorage.getItem(CLOUD_SCRIPTS_PREFIX + userId);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return {};
}

function saveCloudKeys(userId, keys) {
  try {
    localStorage.setItem(CLOUD_SCRIPTS_PREFIX + userId, JSON.stringify(keys));
  } catch { /* quota / private mode */ }
}

function loadCloudProjects(userId) {
  try {
    const raw = localStorage.getItem(CLOUD_PROJECTS_PREFIX + userId);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return {};
}

function saveCloudProjects(userId, keys) {
  try {
    localStorage.setItem(CLOUD_PROJECTS_PREFIX + userId, JSON.stringify(keys));
  } catch { /* quota / private mode */ }
}

function keyFor(projectId, scriptId) {
  return `${projectId}/${scriptId}`;
}


export const useProjectStore = create((set, get) => ({
  currentProject: null,
  currentScriptId: null,
  projects: [],
  scripts: [],
  versions: [],
  versionHistoryOpen: false,
  paragraphHistoryOpen: false,
  scriptReloadKey: 0,

  activeScriptSource: 'local',
  cloudScripts: loadCloudKeys(userBucket()),
  cloudProjects: loadCloudProjects(userBucket()),

  setCurrentProject: (project) => set({ currentProject: project }),
  setCurrentScriptId: (id) => set({ currentScriptId: id }),
  setProjects: (projects) => set({ projects }),
  setScripts: (scripts) => set({ scripts }),
  setVersions: (versions) => set({ versions }),
  setVersionHistoryOpen: (open) => set({ versionHistoryOpen: open }),
  setParagraphHistoryOpen: (open) => set({ paragraphHistoryOpen: open }),
  triggerScriptReload: () => set((state) => ({ scriptReloadKey: state.scriptReloadKey + 1 })),

  setActiveScriptSource: (src) => set({ activeScriptSource: src }),
  markCloudScript: (projectId, scriptId) => {
    const uid = userBucket();
    const keys = { ...get().cloudScripts, [keyFor(projectId, scriptId)]: true  };
    saveCloudKeys(uid, keys);
    set({ cloudScripts: keys });
  },
  unmarkCloudScript: (projectId, scriptId) => {
    const uid = userBucket();
    const keys = { ...get().cloudScripts };
    delete keys[keyFor(projectId, scriptId)];
    saveCloudKeys(uid, keys);
    set({ cloudScripts: keys });
  },
  isCloudScript: (projectId, scriptId) =>
    // A script is cloud-routed if it was explicitly marked OR if it lives in
    // a cloud project. Without the project-level fallback, scripts opened
    // from the ProjectList "Cloud" tab would dispatch to the desktop library API
    // (no per-script marker exists yet) and 404.
    Boolean(
      get().cloudScripts[keyFor(projectId, scriptId)] ||
      get().cloudProjects[projectId],
    ),

  markCloudProject: (projectId) => {
    const uid = userBucket();
    const next = { ...get().cloudProjects, [projectId]: true  };
    saveCloudProjects(uid, next);
    set({ cloudProjects: next });
  },
  unmarkCloudProject: (projectId) => {
    const uid = userBucket();
    const next = { ...get().cloudProjects };
    delete next[projectId];
    saveCloudProjects(uid, next);
    set({ cloudProjects: next });
  },
  isCloudProject: (projectId) => Boolean(get().cloudProjects[projectId]),
  syncCloudProjects: (projectIds) => {
    const uid = userBucket();
    const next = {};
    for (const id of projectIds) next[id] = true;
    saveCloudProjects(uid, next);
    set({ cloudProjects: next });
  },
}));

// The cloud documents of the account that was signed in before the current
// one. A route can still name one of them (the editor that showed it was not
// mounted when the account changed), and opening it under the new account
// would only fail with a confusing "not found".
let previousAccountCloud = { scripts: {}, projects: {} };

/** True when this script was a cloud document of the previously signed-in
 * account and is not one of the current account's. */
export function belongsToPreviousAccount(projectId, scriptId) {
  if (useProjectStore.getState().isCloudScript(projectId, scriptId)) return false;
  return Boolean(previousAccountCloud.scripts[keyFor(projectId, scriptId)] || previousAccountCloud.projects[projectId]);
}

// Reload cloud-script markers whenever the signed-in user changes. This is
// the enforcement for "user B on this device must not see user A's cloud
// files" — local projects stay visible (shared device), but cloud
// metadata is strictly per-account.
useSettingsStore.subscribe((state, prev) => {
  const newId = state.collabAuth.user?.id;
  const oldId = prev.collabAuth.user?.id;
  if (newId === oldId) return;
  const { cloudScripts, cloudProjects } = useProjectStore.getState();
  previousAccountCloud = { scripts: cloudScripts, projects: cloudProjects };
  useProjectStore.setState({
    cloudScripts: loadCloudKeys(newId || 'anonymous'),
    cloudProjects: loadCloudProjects(newId || 'anonymous'),
  });
});
