import { api } from './api.js';
import { forgetLastSessionFor } from './lastSession.js';

export const scriptApi = {
  getScript: (projectId, scriptId) => api.getScript(projectId, scriptId),
  saveScript: (projectId, scriptId, data) => api.saveScript(projectId, scriptId, data),
  deleteScript: async (projectId, scriptId) => {
    const result = await api.deleteScript(projectId, scriptId);
    forgetLastSessionFor(projectId, scriptId);
    return result;
  },
};
