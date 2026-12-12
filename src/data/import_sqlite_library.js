const path = require('node:path');
const { emptyProject, segment, writeJSON } = require('./projectStore');
const { createScript, scriptSize } = require('./project_library');
const { saveCheckpoint } = require('./project_history');

function parse(raw, fallback) {
  return raw == null || raw === '' ? fallback : typeof raw === 'string' ? JSON.parse(raw) : raw;
}

function projectMetadata(row) {
  return { id: row.id, name: row.name, properties: parse(row.properties, {}),
    color: row.color || '', pinned: !!row.pinned, sort_order: row.sort_order ?? 0,
    created_at: row.created_at, updated_at: row.updated_at };
}

function scriptDocument(row, content) {
  const script = createScript({ id: row.id, title: row.title, format: row.format, content,
    createdAt: row.created_at }, row.updated_at);
  Object.assign(script.meta, { page_count: row.page_count ?? 0, size_bytes: scriptSize(content),
    color: row.color || '', pinned: !!row.pinned, sort_order: row.sort_order ?? 0 });
  return script;
}

function templateRecord(row) {
  const { id, name, description, mode, created_at: createdAt, updated_at: updatedAt } = row;
  const forceBreakBefore = parse(row.force_break_before, undefined);
  const lineSpacing = Number(row.line_spacing);
  return { id, name, description, mode, rules: parse(row.rules, {}), createdAt, updatedAt,
    ...(Array.isArray(forceBreakBefore) ? { forceBreakBefore } : {}),
    ...(Number.isFinite(lineSpacing) && lineSpacing > 0 ? { lineSpacing } : {}) };
}

function linkRecord(row) {
  return { scriptId: row.script_id, projectId: row.project_id, path: row.path, format: row.format,
    syncedHash: row.synced_hash || '', syncedMtime: Number(row.synced_mtime) || 0,
    pending: Number(row.pending) === 1, lastError: row.last_error || '' };
}

function readSqlite(filename) {
  // SQLite is used only to import historical OpenDraft data. Opening a project
  // and every operation after migration read and write the JSON library.
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(filename, { readOnly: true, timeout: 5000 });
  try {
    database.exec('BEGIN');
    const tables = new Set(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all()
      .map(row => row.name));
    const table = name => tables.has(name)
      ? database.prepare('SELECT * FROM ' + name + ' ORDER BY rowid').all() : [];
    return {
      projects: table('projects'), scripts: table('scripts'), content: table('script_content'),
      versions: table('version_commits'), checkpoints: table('version_scripts'), oldVersions: table('versions'),
      assets: table('assets'), templates: table('formatting_templates'), locations: table('project_locations'),
      links: table('script_files'), ignores: table('project_folder_ignores'),
      bindings: table('device_project_sync'), bases: table('device_script_sync'), attempts: table('device_sync_attempts'),
    };
  } finally {
    database.close();
  }
}

async function importSqliteLibrary(filename, store, templatesPath) {
  const rows = readSqlite(filename);
  const projects = new Map();
  function state(id) {
    segment(id);
    if (!projects.has(id)) projects.set(id, emptyProject());
    return projects.get(id);
  }

  for (const row of rows.projects) state(row.id).project = projectMetadata(row);
  const contents = new Map(rows.content.map(row => [row.script_id, row.content]));
  for (const row of rows.scripts) {
    const content = parse(contents.has(row.id) ? contents.get(row.id) : row.content, null);
    state(row.project_id).scripts.push(scriptDocument(row, content));
  }
  for (const row of rows.assets) {
    const { project_id: id, tags, ...asset } = row;
    state(id).assets.push({ ...asset, tags: parse(tags, []) });
  }
  for (const row of rows.locations) state(row.project_id).locations = parse(row.data, []);
  for (const row of rows.links) state(row.project_id).links.push(linkRecord(row));
  for (const row of rows.ignores) state(row.project_id).folderIgnores.push(row.name);
  for (const row of rows.bindings) state(row.project_id).sync.binding = row;
  for (const row of rows.bases) {
    const { project_id: id, base_content, ...base } = row;
    state(id).sync.scripts.push({ ...base, base_content: parse(base_content, null) });
  }
  for (const row of rows.attempts) {
    const { project_id: id, ...attempt } = row;
    state(id).sync.attempts.push(attempt);
  }
  for (const [id, value] of projects) await store.write(id, value);
  await writeJSON(templatesPath, rows.templates.map(templateRecord));

  const seen = new Set();
  const byCommit = new Map();
  const concrete = new Map();
  for (const row of rows.checkpoints) {
    if (!byCommit.has(row.commit_id)) byCommit.set(row.commit_id, []);
    byCommit.get(row.commit_id).push(row);
  }
  for (const version of rows.versions.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    seen.add(version.id);
    const scripts = (byCommit.get(version.id) ?? []).map(row => {
      const key = version.project_id + '/' + row.script_id;
      let body;
      if (row.inherited) {
        if (!concrete.has(key)) throw new Error('Missing inherited screenplay in the SQLite library');
        body = concrete.get(key);
      } else {
        body = parse(row.content, null);
        concrete.set(key, body);
      }
      return { meta: { id: row.script_id, title: row.title,
        format: state(version.project_id).scripts.find(script => script.meta.id === row.script_id)?.meta.format
          ?? createScript({ content: body }).meta.format }, content: body };
    });
    await saveCheckpoint(store, version.project_id, {
      id: version.id, message: version.message, createdAt: version.created_at, scripts,
    });
  }
  for (const row of rows.oldVersions) {
    if (seen.has(row.id)) continue;
    const scripts = parse(row.snapshot, []).map(script => ({ meta: { id: script.id, title: script.title,
      format: createScript({ format: script.format, content: script.content }).meta.format }, content: script.content }));
    await saveCheckpoint(store, row.project_id, {
      id: row.id, message: row.message, createdAt: row.created_at, scripts,
    });
  }
}

module.exports = { importSqliteLibrary };
