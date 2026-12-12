const { createHash } = require('node:crypto');
const { createScript } = require('./project_library');

const pendingStates = new Set(['pending', 'conflict', 'problem']);

function recoveryId(prefix, ...key) {
  return prefix + createHash('sha256').update(JSON.stringify(key)).digest('hex');
}

async function recoverOfflineCloudDrafts(store, origin, rows) {
  const projects = new Map();
  for (const row of rows) {
    if (!pendingStates.has(row?.state)) continue;
    const { scope, projectId, scriptId, script, project } = row;
    if (![scope, projectId, scriptId].every(value => typeof value === 'string' && value) ||
        script?.content?.type !== 'doc') {
      continue;
    }
    // A different account, server, or origin may have used the same project ID.
    const id = recoveryId('recovered-', origin, scope, projectId);
    const group = projects.get(id) ?? { name: project?.name, scripts: [] };
    group.scripts.push(createScript({
      id: recoveryId('draft-', scriptId),
      title: typeof script.meta?.title === 'string' && script.meta.title.trim() ? script.meta.title : 'Recovered draft',
      format: script.meta?.format,
      content: script.content,
    }));
    projects.set(id, group);
  }

  for (const [id, { name, scripts }] of projects) {
    await store.update(id, state => {
      // The entire project is published atomically. On retry, keep any edits
      // the writer made to a copy that was already recovered.
      if (state.project) return false;
      const timestamp = new Date().toISOString();
      state.project = {
        id, name: typeof name === 'string' && name.trim() ? name + ' (Recovered)' : 'Recovered drafts',
        properties: {}, color: '', pinned: false, sort_order: 0, created_at: timestamp, updated_at: timestamp,
      };
      state.scripts = scripts;
    }, { optional: true });
  }
}

module.exports = { recoverOfflineCloudDrafts };
