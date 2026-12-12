import { api } from './api.js';
import { forgetLastSessionFor } from './lastSession.js';

export const projectApi = {
  getProject: (id) => api.getProject(id),
  listScripts: (projectId, includePreview = false) => api.listScripts(projectId, includePreview),
  updateProject: (id, data) => api.updateProject(id, data),
  deleteProject: async (id) => {
    const result = await api.deleteProject(id);
    forgetLastSessionFor(id);
    return result;
  },
};
