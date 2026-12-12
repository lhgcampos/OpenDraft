/**
 * projectApi — per-project dispatcher that picks `cloudApi` (remote HTTP) or
 * `api` (the desktop project library / HTTP on web) based on the project's origin
 * stored in projectStore.
 *
 * Same "mode follows the file" rule as scriptApi, lifted up to project-level
 * reads/writes (ProjectList, ProjectView). Without this, a cloud project
 * opened from the project-list "Cloud" tab would have its scripts and
 * metadata served by the desktop library API and either 404 or silently misroute.
 */

import { useProjectStore } from '../stores/projectStore.js';
import { api, } from './api.js';
import { cloudApi } from './cloudApi.js';
import { offlineCloud } from './offlineCloud.js';
import { forgetLastSessionFor } from './lastSession.js';
import { forgetDeviceSyncStatus } from './deviceProjectSync.js';

function pick(projectId) {
  return useProjectStore.getState().isCloudProject(projectId) ? cloudApi : api;
}

export const projectApi = {
  getProject: (id) => (pick(id) === cloudApi ? offlineCloud : api).getProject(id),

  listScripts: (projectId, includePreview = false) =>
    (pick(projectId) === cloudApi ? offlineCloud : api).listScripts(projectId, includePreview),

  updateProject: (
    id,
    data,
  ) => pick(id).updateProject(id, data),

  deleteProject: async (id) => {
    const client = pick(id) === cloudApi ? offlineCloud : api;
    const result = await client.deleteProject(id);
    // Drop the cloud-project marker so a subsequent local create with the
    // same id (extremely unlikely, but cheap to be defensive) doesn't get
    // stuck routing to the cloud.
    useProjectStore.getState().unmarkCloudProject(id);
    forgetLastSessionFor(id);
    forgetDeviceSyncStatus(id);
    return result;
  },
};
