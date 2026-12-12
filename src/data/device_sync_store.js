const { createScript, scriptSize } = require('./project_library');

function currentBinding(sync, binding, generation = false) {
  return !!sync.binding && (generation
    ? sync.binding.enabled === 1 && sync.binding.generation === binding.generation
    : sync.binding.binding_id === binding.binding_id);
}

function updateBound(store, binding, change, generation = false) {
  return store.update(binding.project_id, state => {
    if (!currentBinding(state.sync, binding, generation)) return false;
    change(state.sync);
    return true;
  }, { optional: true });
}

function alterBase(sync, id, change, populate = true) {
  let base = sync.scripts.find(row => row.script_id === id);
  if (!base && populate) {
    base = { script_id: id, content_hash: '', cloud_revision: '', device_updated: '',
      cloud_updated: '', deleted: '', sending_hash: '', base_content: null, base_title: null };
    sync.scripts.push(base);
  }
  if (base) change(base);
}

function registerDeviceSync(register, store) {
  register('library:syncBinding', async (_win, { projectId }) =>
    (await store.read(projectId)).sync.binding ?? undefined);
  register('library:syncBindings', async (_win, { scope }) => {
    const states = await Promise.all((await store.ids()).map(id => store.read(id)));
    return states.flatMap(state => {
      const binding = state.sync.binding;
      return state.project && binding?.enabled && binding.scope === scope ? [binding] : [];
    });
  });
  register('library:syncEnable', (_win, { projectId, scope, bindingId, generation }) =>
    store.update(projectId, state => {
      if (!state.project) return false;
      const previous = state.sync.binding;
      if (previous && previous.scope !== scope) return false;
      state.sync.binding = previous
        ? { ...previous, enabled: 1, generation }
        : { project_id: projectId, scope, binding_id: bindingId, enabled: 1, generation,
          published: 0, last_synced: 0 };
      return true;
    }, { optional: true }));
  register('library:syncDisable', (_win, { projectId, generation }) =>
    store.update(projectId, state => {
      if (state.sync.binding) Object.assign(state.sync.binding, { enabled: 0, generation });
    }));
  register('library:syncPublished', (_win, { binding, lastSynced }) =>
    updateBound(store, binding, sync => {
      sync.binding.published = 1;
      if (lastSynced != null) sync.binding.last_synced = lastSynced;
    }, true));
  register('library:syncRestart', (_win, { projectId, scope, bindingId, generation }) =>
    store.update(projectId, state => {
      if (!state.sync.binding) return false;
      state.sync = { binding: { project_id: projectId, scope, binding_id: bindingId,
        generation, enabled: 1, published: 0, last_synced: 0,
        details_base: state.sync.binding.details_base ?? null,
        locations_base: state.sync.binding.locations_base ?? null,
        locations_revision: state.sync.binding.locations_revision ?? null,
        assets_synced: state.sync.binding.assets_synced ?? null,
      }, scripts: [], attempts: [] };
      return true;
    }));

  register('library:syncScriptBases', async (_win, { projectId }) =>
    (await store.read(projectId)).sync.scripts.map(({ base_content, ...base }) => base));
  register('library:syncScriptBaseContent', async (_win, { projectId, scriptId }) =>
    (await store.read(projectId)).sync.scripts.find(base => base.script_id === scriptId)?.base_content ?? null);
  register('library:syncRememberScriptBase', (_win, { binding, base, content }) =>
    updateBound(store, binding, sync => alterBase(sync, base.script_id, row => {
      Object.assign(row, {
        content_hash: base.content_hash, cloud_revision: base.cloud_revision, device_updated: base.device_updated,
        cloud_updated: base.cloud_updated, deleted: '', sending_hash: '', base_content: content,
      });
    })));
  register('library:syncRememberTitle', (_win, { binding, scriptId, title }) =>
    updateBound(store, binding, sync => alterBase(sync, scriptId, row => { row.base_title = title; }, false)));
  register('library:syncNoteUpload', (_win, { binding, scriptId, hash }) =>
    updateBound(store, binding, sync => alterBase(sync, scriptId, row => { row.sending_hash = hash; })));
  register('library:syncTombstoneScript', (_win, { binding, scriptId, side }) =>
    updateBound(store, binding, sync => alterBase(sync, scriptId, row => {
      row.deleted = side;
      row.sending_hash = '';
    })));
  register('library:syncForgetScript', (_win, { binding, scriptId }) =>
    updateBound(store, binding, sync => { sync.scripts = sync.scripts.filter(base => base.script_id !== scriptId); }));

  register('library:syncReadDeviceContent', async (_win, { projectId, scriptId }) => {
    const script = (await store.read(projectId)).scripts.find(entry => entry.meta.id === scriptId);
    return script && { raw: script.content == null ? null : JSON.stringify(script.content),
      updated_at: script.meta.updated_at, content: script.content };
  });
  register('library:syncPullDeviceContent', (_win, { binding, meta, body, original }) =>
    store.update(binding.project_id, state => {
      if (!currentBinding(state.sync, binding, true)) return false;
      const script = state.scripts.find(entry => entry.meta.id === meta.id);
      if (!original) {
        if (script) return JSON.stringify(script.content) === JSON.stringify(body);
        state.scripts.push(createScript({ id: meta.id, title: meta.title, format: meta.format,
          createdAt: meta.created_at, content: body }));
        return true;
      }
      const raw = script?.content == null ? null : JSON.stringify(script.content);
      if (!script || raw !== original.raw || script.meta.updated_at !== original.updated_at) return false;
      script.content = body;
      script.meta.size_bytes = scriptSize(body);
      script.meta.updated_at = new Date().toISOString();
      return true;
    }));

  const baseFields = ['details_base', 'locations_base', 'locations_revision', 'assets_synced'];
  register('library:syncProjectBases', async (_win, { projectId }) => {
    const { binding } = (await store.read(projectId)).sync;
    return binding ? Object.fromEntries(baseFields.map(key => [key, binding[key] ?? null])) : undefined;
  });
  register('library:syncRememberProjectBases', (_win, { binding, bases }) =>
    updateBound(store, binding, sync => {
      for (const key of baseFields) if (key in bases) sync.binding[key] = bases[key] ?? null;
    }, true));
  register('library:syncAttempts', async (_win, { projectId }) => (await store.read(projectId)).sync.attempts);
  register('library:syncWriteAttempt', (_win, { projectId, record }) =>
    store.update(projectId, state => {
      if (!state.sync.binding) return;
      const index = state.sync.attempts.findIndex(item => item.item === record.item);
      if (index < 0) state.sync.attempts.push(record);
      else state.sync.attempts[index] = record;
    }));
  register('library:syncClearAttempt', (_win, { projectId, item }) =>
    store.update(projectId, state => {
      state.sync.attempts = state.sync.attempts.filter(row => row.item !== item);
    }));
}

module.exports = { registerDeviceSync };
