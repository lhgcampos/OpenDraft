const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { segment, readJSON, writeJSON } = require('./projectStore');
const { registerHistory } = require('./project_history');

const treatmentBlocks = new Set([
  'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule',
]);

function normalizeFormat(value, content) {
  const format = typeof value === 'string' ? value.trim() : '';
  if (format && format !== 'json') return format;
  return Array.isArray(content?.content) && content.content.length &&
    content.content.every(node => treatmentBlocks.has(node?.type)) ? 'treatment' : 'screenplay';
}

function docHasAnyText(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'hardBreak' || (node.type === 'text' && typeof node.text === 'string' && node.text.trim())) return true;
  return Array.isArray(node.content) && node.content.some(docHasAnyText);
}

function scriptSize(content) {
  return content == null ? 0 : Buffer.byteLength(JSON.stringify(content), 'utf8');
}

function createScript(data, timestamp = new Date().toISOString()) {
  const content = data.content ?? null;
  return {
    meta: {
      id: data.id ?? randomUUID(),
      title: String(data.title ?? ''),
      author: '', format: normalizeFormat(data.format, content),
      created_at: data.createdAt ?? timestamp, updated_at: timestamp, page_count: 0,
      size_bytes: scriptSize(content), color: '', pinned: false, sort_order: 0, preview: '',
    },
    content,
  };
}

function findScript(state, id) {
  const script = state.scripts.find(entry => entry.meta.id === id);
  if (!script) throw new Error('Script not found: ' + id);
  return script;
}

async function listProjects(store) {
  const states = await Promise.all((await store.ids()).map(id => store.read(id)));
  return states.flatMap(state => state.project ? [state.project] : [])
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

function updatedFields(target, changes, fields) {
  for (const key of fields) {
    if (changes[key] !== undefined) target[key] = changes[key];
  }
}

function validateLink(link) {
  segment(link.scriptId);
  segment(link.projectId);
  if (typeof link.path !== 'string' || !path.isAbsolute(link.path)) throw new Error('Invalid linked file path');
}

function registerProjectLibrary(register, store, libraryDirectory) {
  register('library:ping', async () => { await store.ids(); });
  register('library:projectList', () => listProjects(store));
  register('library:projectCreate', (_win, { name, properties }) => {
    const id = randomUUID();
    const timestamp = new Date().toISOString();
    return store.update(id, state => {
      state.project = { id, name: String(name ?? ''), properties: properties ?? {}, color: '',
        pinned: false, sort_order: 0, created_at: timestamp, updated_at: timestamp };
      return state.project;
    }, { optional: true });
  });
  register('library:projectRead', async (_win, { projectId }) => {
    const { project } = await store.read(projectId);
    if (!project) throw new Error('Project not found: ' + projectId);
    return project;
  });
  register('library:projectUpdate', (_win, { projectId, changes }) =>
    store.update(projectId, state => {
      updatedFields(state.project, changes, ['name', 'color', 'pinned', 'sort_order']);
      if (changes.properties) state.project.properties = { ...state.project.properties, ...changes.properties };
      state.project.updated_at = new Date().toISOString();
      return state.project;
    }));
  register('library:projectDelete', (_win, { projectId }) => store.remove(projectId));
  register('library:projectReorder', async (_win, { items }) => {
    for (const { id, sort_order } of items) {
      // A project removed in a different window does not break reordering.
      await store.update(id, state => { if (state.project) state.project.sort_order = sort_order; }, { optional: true });
    }
  });

  register('library:scriptList', async (_win, { projectId }) =>
    (await store.read(projectId)).scripts.map(script => script.meta)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)));
  register('library:scriptRead', async (_win, { projectId, scriptId }) =>
    findScript(await store.read(projectId), scriptId));
  register('library:scriptCreate', (_win, { projectId, data }) =>
    store.update(projectId, state => {
      const script = createScript({ title: data.title, content: data.content, format: normalizeFormat(data.format) });
      state.scripts.push(script);
      state.project.updated_at = script.meta.updated_at;
      return script;
    }));
  register('library:scriptSave', (_win, { projectId, scriptId, data }) =>
    store.update(projectId, state => {
      const script = findScript(state, scriptId);
      const titleChanged = data.title != null && data.title !== script.meta.title;
      if (data.content !== undefined && !data.allowEmptyBody &&
          docHasAnyText(script.content) && !docHasAnyText(data.content)) {
        throw new Error('Refusing to overwrite "' + (data.title ?? script.meta.title) + '" with an empty document');
      }
      if (data.content != null) script.content = data.content;
      updatedFields(script.meta, data, ['title', 'color', 'pinned', 'sort_order']);
      script.meta.size_bytes = scriptSize(script.content);
      script.meta.updated_at = new Date().toISOString();
      state.project.updated_at = script.meta.updated_at;
      return { ...script, titleChanged };
    }));
  register('library:scriptDelete', (_win, { projectId, scriptId }) =>
    store.update(projectId, state => {
      state.scripts = state.scripts.filter(script => script.meta.id !== scriptId);
      state.project.updated_at = new Date().toISOString();
    }));
  register('library:scriptReorder', (_win, { projectId, items }) =>
    store.update(projectId, state => {
      const changes = new Map(items.map(item => [item.id, item.sort_order]));
      for (const script of state.scripts) {
        if (changes.has(script.meta.id)) script.meta.sort_order = changes.get(script.meta.id);
      }
    }));
  register('library:scriptDuplicate', (_win, { projectId, scriptId }) =>
    store.update(projectId, state => {
      const original = findScript(state, scriptId);
      const duplicate = createScript({
        title: original.meta.title + ' (Copy)', format: original.meta.format, content: original.content,
      });
      state.scripts.push(duplicate);
      state.project.updated_at = duplicate.meta.updated_at;
      return duplicate;
    }));

  register('library:locationRead', async (_win, { projectId }) => (await store.read(projectId)).locations);
  register('library:locationWrite', (_win, { projectId, locations, original }) =>
    store.update(projectId, state => {
      if (!state.project) return false;
      const raw = state.locations !== null ? JSON.stringify(state.locations) : null;
      if (original !== undefined && original !== raw) return false;
      state.locations = locations;
      return true;
    }, { optional: true }));
  register('library:locationScripts', async (_win, { projectId }) =>
    (await store.read(projectId)).scripts.flatMap(script => script.content ? [script.content] : []));

  function readLinks(projectId) {
    return projectId ? store.read(projectId).then(state => state.links) :
      store.ids().then(ids => Promise.all(ids.map(id => store.read(id)))).then(states => states.flatMap(state => state.links));
  }
  register('library:linkList', async (_win, { projectId, scriptId, pending } = {}) =>
    (await readLinks(projectId)).filter(link => (!scriptId || link.scriptId === scriptId) && (!pending || link.pending)));
  register('library:linkRecord', (_win, { link }) => {
    validateLink(link);
    return store.update(link.projectId, state => {
      const index = state.links.findIndex(entry => entry.scriptId === link.scriptId);
      if (index < 0) state.links.push(link);
      else state.links[index] = link;
    });
  });
  register('library:linkDelete', async (_win, { scriptId, projectId }) => {
    const link = (await readLinks(projectId)).find(row => row.scriptId === scriptId);
    if (link) {
      await store.update(link.projectId, state => {
        state.links = state.links.filter(row => row.scriptId !== scriptId);
      }, { optional: true });
    }
  });
  register('library:folderIgnores', async (_win, { projectId }) => (await store.read(projectId)).folderIgnores);
  register('library:folderIgnoreUpdate', (_win, { projectId, name, forget }) =>
    store.update(projectId, state => {
      if (name === undefined) state.folderIgnores = [];
      else {
        const key = name.toLowerCase();
        if (forget) state.folderIgnores = state.folderIgnores.filter(entry => entry !== key);
        else if (!state.folderIgnores.includes(key)) state.folderIgnores.push(key);
      }
    }, { optional: true }));

  const templatePath = path.join(libraryDirectory, 'formatting-templates.json');
  const templateKey = Symbol('formatting templates');
  register('library:templateList', async () => (await readJSON(templatePath, []))
    .sort((a, b) => a.name.localeCompare(b.name)));
  register('library:templateRecord', (_win, { template, id }) => store.run(templateKey, async () => {
    const templates = await readJSON(templatePath, []);
    const key = segment(id ?? template.id);
    const index = templates.findIndex(item => item.id === key);
    if (index < 0 && !id) templates.push(template);
    else if (index >= 0 && id) templates[index] = { ...templates[index], ...template, id };
    else if (index >= 0) throw new Error('Formatting template already exists: ' + key);
    await writeJSON(templatePath, templates);
  }));
  register('library:templateDelete', (_win, { id }) => store.run(templateKey, async () => {
    const templates = await readJSON(templatePath, []);
    await writeJSON(templatePath, templates.filter(item => item.id !== id));
  }));

  registerHistory(register, store, createScript);
}

module.exports = { registerProjectLibrary, createScript, normalizeFormat, scriptSize };
