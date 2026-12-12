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
import { forgetLastSessionFor } from './lastSession.js';


function pickFor(projectId, scriptId) {
  const isCloud = useProjectStore.getState().isCloudScript(projectId, scriptId);
  return isCloud ? cloudApi : api;
}

export const scriptApi = {
  getScript: (projectId, scriptId) => pickFor(projectId, scriptId).getScript(projectId, scriptId),

  saveScript: (projectId, scriptId, data) => pickFor(projectId, scriptId).saveScript(projectId, scriptId, data),

  deleteScript: async (
    projectId,
    scriptId,
  ) => {
    const result = await pickFor(projectId, scriptId).deleteScript(projectId, scriptId);
    // Clean up the cloud-script marker so a subsequent create with the same
    // (projectId, scriptId) does not resurrect a stale cloud routing.
    useProjectStore.getState().unmarkCloudScript(projectId, scriptId);
    forgetLastSessionFor(projectId, scriptId);
    return result;
  },
};
