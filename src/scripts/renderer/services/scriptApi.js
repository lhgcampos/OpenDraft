/**
 * scriptApi — per-script dispatcher that picks `cloudApi` (remote HTTP) or
 * `api` (the desktop project library / HTTP on web) based on the script's origin
 * stored in projectStore.
 *
 * Rule: "mode follows the file". A script opened from the cloud saves back
 * to the cloud; a locally-created script saves locally. The editor calls
 * into this module instead of `api` directly, so save/load/delete routing
 * just works.
 */

import { useProjectStore } from '../stores/projectStore.js';
import { api } from './api.js';
import { cloudApi } from './cloudApi.js';
import { offlineCloud } from './offlineCloud.js';
import { refreshDeviceScript, wakeDeviceProjectSync } from './deviceProjectSync.js';
import { forgetLastSessionFor } from './lastSession.js';


function pickFor(projectId, scriptId) {
  const isCloud = useProjectStore.getState().isCloudScript(projectId, scriptId);
  return isCloud ? cloudApi : api;
}

export const scriptApi = {
  getScript: async (projectId, scriptId) => {
    if (pickFor(projectId, scriptId) === cloudApi) return offlineCloud.getScript(projectId, scriptId);
    await refreshDeviceScript(projectId, scriptId).catch(error => console.warn('[cloud] local script refresh:', error));
    return api.getScript(projectId, scriptId);
  },

  saveScript: async (
    projectId,
    scriptId,
    data


,
  ) => {
    const client = pickFor(projectId, scriptId);
    if (client === cloudApi && data.content !== undefined
      && data.title === undefined && data.color === undefined && data.pinned === undefined && data.sort_order === undefined) {
      return offlineCloud.saveScript(projectId, scriptId, data.content);
    }
    const result = await client.saveScript(projectId, scriptId, data);
    if (client === api && data.content !== undefined) wakeDeviceProjectSync(projectId);
    return result;
  },

  deleteScript: async (
    projectId,
    scriptId,
  ) => {
    const client = pickFor(projectId, scriptId) === cloudApi ? offlineCloud : api;
    const result = await client.deleteScript(projectId, scriptId);
    // Clean up the cloud-script marker so a subsequent create with the same
    // (projectId, scriptId) does not resurrect a stale cloud routing.
    useProjectStore.getState().unmarkCloudScript(projectId, scriptId);
    forgetLastSessionFor(projectId, scriptId);
    return result;
  },
};
