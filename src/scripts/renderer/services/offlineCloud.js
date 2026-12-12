/** Device copies of cloud scripts. The local script and its outbox entry are
 * committed together. A conditional upload never replaces a different cloud
 * revision, and acknowledging it never clears a newer local edit. */
import { getApiBase } from '../config.js';
import { showToast } from '../components/Toast.jsx';
import { keepEditsBeside } from './liveScripts.js';
import { t } from '../i18n/index.js';
import { useSettingsStore, } from '../stores/settingsStore.js';
import { docHasAnyText } from '../utils/docText.js';
import { autoMerge, withMergeCopies } from '../utils/scriptMerge.js';
import { prepareScriptWrite } from '../utils/reviewSave.js';
import { sha256Hex } from '../utils/sha256.js';
import { uuid } from '../utils/uuid.js';
import { ApiError, quotaKind, } from './api.js';
import { cloudApi, } from './cloudApi.js';
import { isNativeApp } from './platform.js';
import { scriptOpenAnywhere, scriptShowingNow } from './openDocuments.js';
import {
  cacheOfflineCatalog, clearSyncedOfflineData, editOfflineScript, pendingOfflineScripts, readOfflineCatalog,
  readOfflineScript, removeOfflineScripts, unresolvedOfflineScripts,
} from './offlineCloudStore.js';


const statuses = new Map();
const listeners = new Set();
// Online-only documents keep their last known revision when the server has one.
const onlineOnly = new Map();
// The cloud revision each open merge dialog was built on, by status key. A merge
// is only uploaded onto that revision: one saved meanwhile is merged in first.
const mergedRevisions = new Map();
let generation = 0;
let observedScope;

function scopeKey(auth = useSettingsStore.getState().collabAuth) {
  if (!isNativeApp()) return null;
  return auth.user?.id && auth.accessToken ? JSON.stringify([getApiBase(), auth.user.id]) : null;
}

export function scopeForCloud() {
  const key = observeScope();
  const epoch = generation;
  return key ? { key, base: getApiBase(), isCurrent: () => observeScope() === key && generation === epoch } : null;
}

function observeScope() {
  const key = scopeKey();
  if (key !== observedScope) {
    observedScope = key;
    generation++;
  }
  return key;
}

function statusKey(scope, projectId, scriptId) {
  return JSON.stringify([scope, projectId, scriptId]);
}

export function subscribeOfflineCloud(notify) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function offlineCloudStatus(projectId, scriptId) {
  if (!projectId || !scriptId) return null;
  const scope = scopeKey();
  return scope ? statuses.get(statusKey(scope, projectId, scriptId)) ?? null : null;
}

function showStatus(row, state = row.state) {
  const key = statusKey(row.scope, row.projectId, row.scriptId);
  const previous = statuses.get(key);
  if (previous?.state === state && previous.lastSynced === row.lastSynced) return;
  statuses.set(key, { state, lastSynced: row.lastSynced });
  for (const notify of listeners) notify();
}

function assertCurrent(scope) {
  if (!scope.isCurrent()) throw new Error(t('toolbar:status.save.cloudProblem'));
}

function requireScope() {
  const scope = scopeForCloud();
  if (!scope) throw new Error(t('toolbar:status.save.cloudSignIn'));
  return scope;
}

function forgetStatus(scope, projectId, scriptId) {
  const prefix = JSON.stringify([scope, projectId, scriptId].filter(value => value !== undefined)).slice(0, -1);
  for (const key of new Set([...statuses.keys(), ...onlineOnly.keys()])) {
    if (!key.startsWith(`${prefix},`) && key !== `${prefix}]`) continue;
    statuses.delete(key);
    onlineOnly.delete(key);
  }
  for (const notify of listeners) notify();
}

let persistenceRequested = false;
function requestPersistence() {
  if (persistenceRequested || !navigator.storage?.persist) return;
  persistenceRequested = true;
  void navigator.storage.persist().catch(error => console.warn('[cloud] persistent storage:', error));
}

function canUseOfflineCopy(error) {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408 || error.status === 429;
}

async function readCatalog(key, fetchRemote, scope = scopeForCloud()) {
  if (!scope) return fetchRemote();
  try {
    if (!navigator.onLine) throw new Error(t('toolbar:status.save.cloudUnavailable'));
    const fresh = await fetchRemote(scope);
    assertCurrent(scope);
    await cacheOfflineCatalog(scope.key, key, fresh, scope.isCurrent).catch(error => console.warn('[cloud] catalogue cache:', error));
    assertCurrent(scope);
    return fresh;
  } catch (error) {
    assertCurrent(scope);
    if (!canUseOfflineCopy(error)) throw error;
    const cached = await readOfflineCatalog(scope.key, key);
    assertCurrent(scope);
    if (cached !== undefined) return cached;
    throw error;
  }
}

// Preserve a way to reopen local edits even when the project or script was
// removed on another device. Clean, deleted copies stay out of the browser.
async function unresolved(scope) {
  return unresolvedOfflineScripts(scope.key).catch(() => []);
}

async function retainedProject(key, cached) {
  if (cached) return cached;
  const row = await readOfflineScript(key).catch(() => undefined);
  if (!row) return undefined;
  const { title, created_at, updated_at } = row.script.meta;
  return row.project ?? { id: row.projectId, name: title, created_at, updated_at,
    properties: {
      genre: '', logline: '', synopsis: '', author: '', contact: '', copyright: '', draft: '', language: '', format: '',
      production_company: '', director: '', producer: '', status: '', target_length: '', notes: '',
      wga_registration: '', wga_registration_date: '', copyright_registration: '', copyright_year: '',
      agent_name: '', agent_contact: '', manager_name: '', manager_contact: '', comparables: '', bio: '', submissions: [],
    }, color: '', pinned: false, sort_order: 0 };
}

export const offlineCloud = {
  listProjects: () => readCatalog('projects', async scope => {
    const fresh = await cloudApi.listProjects(scope);
    if (!scope) return fresh;
    const present = new Set(fresh.map(project => project.id));
    const cached = await readOfflineCatalog(scope.key, 'projects').catch(() => undefined);
    const retained = [];
    for (const key of await unresolved(scope)) {
      const id = key[1];
      if (present.has(id)) continue;
      const project = await retainedProject(key, cached?.find(item => item.id === id));
      if (project) {
        retained.push(project);
        present.add(id);
      }
    }
    return [...fresh, ...retained];
  }),

  getProject: (projectId) => readCatalog(`project:${projectId}`, async scope => {
    try {
      return await cloudApi.getProject(projectId, scope);
    } catch (error) {
      if (!scope || !(error instanceof ApiError) || error.status !== 404) throw error;
      const key = (await unresolved(scope)).find(([, id]) => id === projectId);
      if (key) {
        const cached = await readOfflineCatalog(scope.key, `project:${projectId}`).catch(() => undefined);
        const copied = await retainedProject(key, cached);
        if (copied) return copied;
      }
      throw error;
    }
  }),

  listScripts: (projectId, includePreview = false) =>
    readCatalog(`scripts:${projectId}:${includePreview}`, async scope => {
      if (!scope) return cloudApi.listScripts(projectId, includePreview);
      const local = (await unresolved(scope)).filter(([, id]) => id === projectId);
      let remote;
      try {
        remote = await cloudApi.listScripts(projectId, includePreview, scope);
      } catch (error) {
        if (!local.length || !(error instanceof ApiError) || error.status !== 404) throw error;
        remote = [];
      }
      const present = new Set(remote.map(script => script.id));
      const retained = await Promise.all(local.filter(([, , id]) => !present.has(id)).map(readOfflineScript));
      return [...remote, ...retained.flatMap(row => row ? [row.script.meta] : [])];
    }),

  /** The script to open or read. ``checkLive`` (the default) first asks the
   *  cloud whether a script with unsent edits has since gone live; reading
   *  it for a copy does not need to. */
  getScript: async (projectId, scriptId, options) => {
    const scope = scopeForCloud();
    if (!scope) return cloudApi.getScript(projectId, scriptId);
    const key = [scope.key, projectId, scriptId] ;
    const cached = await readOfflineScript([...key]).catch(error => {
      console.warn('[cloud] script cache:', error);
      return undefined;
    });
    assertCurrent(scope);
    if (options?.checkLive !== false && cached && cached.state !== 'synced' && navigator.onLine) {
      // Shared since these edits were made: it is edited live now and the
      // edits here cannot be sent, so open it live rather than locally.
      const live = await cloudApi.getScript(projectId, scriptId, scope).catch(() => null);
      assertCurrent(scope);
      if (live?.live) {
        // Keep this device's unsent edits beside it, then let them go here:
        // they can no longer be uploaded to the live script.
        const content = cached.script.content;
        const kept = content
          ? await keepEditsBeside(projectId, cached.script.meta.title, content, cached.script.meta.format)
          : null;
        if (kept || !content) {
          // Only the row the copy was made from: anything saved here since stays.
          const copied = JSON.stringify(content ?? null);
          await editOfflineScript([...key], (current) => (current && (current.revision !== cached.revision
            || JSON.stringify(current.script.content ?? null) !== copied) ? current : {
            scope: scope.key, projectId, scriptId, revision: live.content_revision ?? cached.revision,
            script: live, project: cached.project, state: 'synced', lastSynced: Date.now(),
            base: live.content ?? undefined,
          })).catch((error) => console.warn('[cloud] could not settle the live script copy:', error));
          if (kept) showToast(t('projects:view.nowLive', { title: kept }), 'info');
        }
        return live;
      }
    }
    if (cached && (cached.state !== 'synced' || !navigator.onLine)) {
      showStatus(cached);
      if (cached.state === 'pending') wakeOfflineSync();
      return cached.script;
    }
    try {
      if (!navigator.onLine) throw new Error(t('toolbar:status.save.cloudUnavailable'));
      const script = await cloudApi.getScript(projectId, scriptId, scope);
      assertCurrent(scope);
      const revision = script.content_revision;
      const id = statusKey(...key);
      if (!revision) {
        if (!cached) onlineOnly.set(id, null);
        return script;
      }
      const project = await readOfflineCatalog(scope.key, `project:${projectId}`).catch(() => undefined);
      const row = await editOfflineScript([...key], current => {
        assertCurrent(scope);
        if (current && (current.state !== 'synced' || current.revision !== cached?.revision)) return current;
        return {
          scope: scope.key, projectId, scriptId, revision, script, project, state: 'synced', lastSynced: Date.now(),
          base: script.content ?? undefined,
        };
      }).catch(error => {
        if (cached) throw error;
        assertCurrent(scope);
        console.warn('[cloud] script cache:', error);
        onlineOnly.set(id, revision);
        return undefined;
      });
      assertCurrent(scope);
      if (!row) return script;
      onlineOnly.delete(id);
      showStatus(row);
      return row.script;
    } catch (error) {
      assertCurrent(scope);
      if (!cached || !canUseOfflineCopy(error)) throw error;
      showStatus(cached);
      return cached.script;
    }
  },

  saveScript: async (projectId, scriptId, content) => {
    if (!isNativeApp()) return cloudApi.saveScript(projectId, scriptId, { content });
    const scope = requireScope();
    const id = statusKey(scope.key, projectId, scriptId);
    const prepared = prepareScriptWrite({ content }).content;
    let hasDeviceRow = false;
    const row = await editOfflineScript([scope.key, projectId, scriptId], current => {
      assertCurrent(scope);
      if (!current) return undefined;
      hasDeviceRow = true;
      if (!docHasAnyText(prepared) && docHasAnyText(current.script.content)) {
        throw new Error(t('toolbar:status.save.cloudProblem'));
      }
      return {
        ...current,
        script: { ...current.script, content: prepared },
        operation: uuid(),
        state: current.state === 'conflict' ? 'conflict' : 'pending',
        // A synced row's content is the cloud's at its revision: keep it as the
        // merge base before the first local edit replaces it.
        base: current.base ?? (current.state === 'synced' ? current.script.content ?? undefined : undefined),
      };
    }).catch(error => {
      if (hasDeviceRow || !onlineOnly.has(id)) throw error;
      return undefined;
    });
    assertCurrent(scope);
    if (!row) {
      const revision = onlineOnly.get(id);
      if (!navigator.onLine || revision === undefined) throw new Error(t('toolbar:status.save.cloudUnavailable'));
      const saved = revision === null
        ? await cloudApi.saveScript(projectId, scriptId, { content }, scope)
        : await cloudApi.uploadOfflineScript(projectId, scriptId, prepared, revision, scope);
      assertCurrent(scope);
      onlineOnly.set(id, saved.content_revision ?? revision);
      return saved;
    }
    onlineOnly.delete(id);
    requestPersistence();
    showStatus(row);
    if (row.state === 'pending') wakeOfflineSync();
    return row.script;
  },

  deleteScript: (projectId, scriptId) => deleteCloudItem(projectId, scriptId),
  deleteProject: (projectId) => deleteCloudItem(projectId),
  duplicateScript: async (projectId, scriptId) => {
    const scope = isNativeApp() ? requireScope() : undefined;
    const original = await offlineCloud.getScript(projectId, scriptId, { checkLive: false });
    if (scope) assertCurrent(scope);
    return cloudApi.createScript(projectId, {
      title: `${original.meta.title} (copy)`, // i18n-ignore: stored as the new script's title.
      content: original.content,
      format: original.meta.format,
    }, scope);
  },
};

async function deleteCloudItem(projectId, scriptId) {
  const removeRemote = (scope) => scriptId
    ? cloudApi.deleteScript(projectId, scriptId, scope)
    : cloudApi.deleteProject(projectId, scope);
  if (!isNativeApp()) return removeRemote();
  const scope = requireScope();
  let response;
  try {
    response = await removeRemote(scope);
  } catch (error) {
    assertCurrent(scope);
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    const retained = await unresolved(scope);
    if (!retained.some(([, project, script]) => project === projectId && (!scriptId || script === scriptId))) throw error;
    response = { message: 'ok' }; // i18n-ignore: synthetic API response, callers supply the UI message.
  }
  await removeOfflineScripts(scope.key, projectId, scriptId);
  assertCurrent(scope);
  forgetStatus(scope.key, projectId, scriptId);
  return response;
}

/** Use the cloud copy, put the device copy back in the queue, or upload a merge
 * of the two. Works for a conflict and for an upload the server rejected
 * (`problem`), so neither can leave a script stuck. Keeping one whole version
 * first saves the other as a new cloud screenplay, so no text is lost.
 *
 * A merge goes up only onto the cloud revision it was built on
 * (`mergedRevision`, else the one `readOfflineCloudMerge` last read). If the
 * cloud moved on while the writer was merging, nothing is saved and the error
 * carries the new copies (`outdatedMergeCopies`), so the dialog can build the
 * merge again with the other device's changes in it. */
export async function resolveOfflineCloudConflict(projectId, scriptId,
  choice, content,
  mergedRevision) {
  const scope = requireScope();
  const key = [scope.key, projectId, scriptId];
  const id = statusKey(...key);
  const local = await readOfflineScript(key);
  if (local?.state !== 'conflict' && local?.state !== 'problem') throw new Error(t('toolbar:status.save.cloudProblem'));
  if (choice === 'merged' && !content) throw new Error(t('toolbar:status.save.cloudProblem'));
  let cloud;
  try {
    cloud = await cloudApi.getScript(projectId, scriptId, scope);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    // The cloud copy is gone, so there is nothing to upload onto. Say so rather
    // than reporting a generic sync problem.
    if (choice !== 'cloud') throw new Error(t('toolbar:status.save.cloudDeleted'));
  }
  assertCurrent(scope);
  const revision = cloud?.content_revision;
  if (choice !== 'cloud' && !revision) throw new Error(t('toolbar:status.save.cloudProblem'));
  if (choice === 'merged' && revision) {
    const against = mergedRevision ?? mergedRevisions.get(id);
    if (against !== revision) {
      if (!cloud?.content) throw new Error(t('toolbar:status.save.cloudDeleted'));
      // Another device saved while the dialog was open. Uploading now would
      // replace its changes, so build the merge again on top of them.
      mergedRevisions.set(id, revision);
      console.info('[cloud] the cloud copy changed during the merge of', scriptId, { against, revision });
      throw withMergeCopies(new Error(t('toolbar:status.save.cloudChangedDuringMerge')), {
        base: local.base ?? null, cloud: cloud.content, cloudRevision: revision,
      });
    }
  }
  const prepared = content && prepareScriptWrite({ content }).content;

  // Keep the version that loses as its own screenplay: this device's text
  // whenever the cloud's replaces it, and the cloud's when this device's
  // replaces it in a real conflict (a refused upload has no other device's work).
  const deviceText = (prepared && choice !== 'merged' ? prepared : undefined) ?? local.script.content;
  const differs = !!cloud?.content && !!deviceText && JSON.stringify(cloud.content) !== JSON.stringify(deviceText);
  if (differs && cloud && (choice === 'cloud' || (choice === 'device' && local.state === 'conflict'))) {
    const [title, copy] = choice === 'device'
      // i18n-ignore: stored as the new screenplay's title.
      ? [`${cloud.meta.title} (cloud copy)`, cloud.content]
      // i18n-ignore: stored as the new screenplay's title.
      : [`${local.script.meta.title} (device copy)`, deviceText];
    const digest = sha256Hex(JSON.stringify(copy ?? null));
    // Already saved by an earlier try whose next step failed: not saved twice.
    if (local.keptCopy?.choice !== choice || local.keptCopy.digest !== digest) {
      try {
        await cloudApi.createScript(projectId, { title, content: copy, format: cloud.meta.format }, scope);
      } catch (error) {
        // The plan's screenplay limit: the copy cannot be kept, so nothing is
        // replaced either. Say why and what still works.
        if (error instanceof ApiError && error.status === 402) {
          console.warn('[cloud] no room for the kept copy of', scriptId, error);
          if (quotaKind(error) !== 'files') throw new Error(t('toolbar:status.save.cloudCopyStorage'));
          throw new Error(t(choice === 'cloud'
            ? 'toolbar:status.save.cloudCopyQuotaDevice' : 'toolbar:status.save.cloudCopyQuotaCloud'));
        }
        throw error;
      }
      assertCurrent(scope);
      await editOfflineScript(key, current => current?.state === 'conflict' || current?.state === 'problem'
        ? { ...current, keptCopy: { choice, digest } } : current)
        .catch(error => console.warn('[cloud] could not record the kept copy of', scriptId, error));
      assertCurrent(scope);
    }
  }

  const row = await editOfflineScript(key, current => {
    assertCurrent(scope);
    if (current?.state !== 'conflict' && current?.state !== 'problem') {
      throw new Error(t('toolbar:status.save.cloudProblem'));
    }
    if (choice !== 'cloud' && revision) {
      // An autosave that landed during the fetch is newer than the editor
      // content captured at the click, so it must win — unless this is a merge,
      // which the writer built on purpose from both copies.
      const edited = current.operation !== local.operation;
      const body = choice === 'merged' ? prepared : !edited && prepared ? prepared : current.script.content;
      if (!docHasAnyText(body) && docHasAnyText(current.script.content) && choice !== 'merged') {
        throw new Error(t('toolbar:status.save.cloudProblem'));
      }
      return { ...current, script: { ...current.script, content: body },
        revision, base: cloud?.content ?? undefined, state: 'pending', operation: uuid(), inFlight: undefined,
        keptCopy: undefined };
    }
    if (!cloud || !revision) return undefined;
    return {
      scope: scope.key, projectId, scriptId, revision, script: cloud, state: 'synced', lastSynced: Date.now(),
      base: cloud.content ?? undefined,
    };
  });
  assertCurrent(scope);
  mergedRevisions.delete(id);
  if (row) {
    showStatus(row);
    if (row.state === 'pending') wakeOfflineSync();
  } else {
    forgetStatus(scope.key, projectId, scriptId);
    if (cloud) onlineOnly.set(statusKey(...key), null);
  }
  return cloud ? 'resolved' : 'removed';
}

async function missingCloudScript(error, scope, row) {
  if (!(error instanceof ApiError) || error.status !== 404) return false;
  if ((error.body )?.detail?.code === 'offline_script_missing') return true;
  // An older or rolled-back server can return 404 for the route itself.
  try {
    await cloudApi.getScript(row.projectId, row.scriptId, scope);
    return false;
  } catch (probeError) {
    return probeError instanceof ApiError && probeError.status === 404;
  }
}

async function upload(scope, queued) {
  const key = [scope.key, queued.projectId, queued.scriptId];
  const row = await editOfflineScript(key, current => {
    if (!scope.isCurrent() || current?.state !== 'pending' || current.inFlight
      || !current.script.content || !current.operation) return current;
    return { ...current, inFlight: { operation: current.operation, content: current.script.content } };
  });
  const sent = row?.inFlight;
  if (!row || row.state !== 'pending' || !sent || !scope.isCurrent()) return false;
  showStatus(row, 'syncing');
  try {
    const script = await cloudApi.uploadOfflineScript(row.projectId, row.scriptId, sent.content, row.revision, scope);
    if (!scope.isCurrent()) return false;
    const revision = script.content_revision;
    if (!revision) throw new Error('Conditional upload returned no revision');
    const lastSynced = Date.now();
    const next = await editOfflineScript(key, current => {
      if (!scope.isCurrent() || current?.revision !== row.revision || current.state !== 'pending'
        || current.inFlight?.operation !== sent.operation) return current;
      // A newer edit keeps its body and uses the revision of the acknowledged upload.
      if (current.operation !== sent.operation) {
        return { ...current, revision, lastSynced, inFlight: undefined, base: script.content ?? sent.content };
      }
      return {
        ...current, script, revision, lastSynced, state: 'synced', operation: undefined, inFlight: undefined,
        base: script.content ?? undefined,
      };
    });
    if (next && scope.isCurrent()) {
      showStatus(next);
      if (next.state === 'pending') wakeOfflineSync();
    }
    return false;
  } catch (error) {
    if (!scope.isCurrent()) return false;
    const status = error instanceof ApiError ? error.status : undefined;
    // The cloud changed since this copy was taken. When the changes do not
    // overlap and no editor has the script open, merge them and upload again.
    if (status === 412 && await mergeWithCloud(scope, row, sent.operation)) return false;
    if (!scope.isCurrent()) return false;
    const state = status === 412 || await missingCloudScript(error, scope, row) ? 'conflict'
      : status !== undefined && status >= 400 && status < 500
        && status !== 401 && status !== 403 && status !== 404 && status !== 408 && status !== 429 ? 'problem' : 'pending';
    const next = await editOfflineScript(key, current =>
      scope.isCurrent() && current?.revision === row.revision && current.state === 'pending'
        && current.inFlight?.operation === sent.operation
        ? { ...current, state, inFlight: state === 'pending' ? current.inFlight : undefined } : current);
    if (next && scope.isCurrent()) showStatus(next);
    return scope.isCurrent() && next?.state === 'pending';
  }
}

/** Three-way merge of a rejected upload with the cloud's newer copy, done only
 * when nothing overlaps and the script is not open in an editor. The merged
 * text replaces the device copy and goes back in the queue on the cloud's
 * revision. Returns whether it did. */
async function mergeWithCloud(scope, row, operation) {
  const local = row.script.content;
  if (!row.base || !local) return false;
  // Settings → Saving: the writer can ask to review every two-sided change.
  if (!useSettingsStore.getState().autoMergeEdits) return false;
  try {
    if (await scriptOpenAnywhere(row.projectId, row.scriptId)) return false;
    const cloud = await cloudApi.getScript(row.projectId, row.scriptId, scope);
    const revision = cloud.content_revision;
    // The same revision means the cloud did not move: nothing to merge in.
    if (!scope.isCurrent() || !revision || revision === row.revision || !cloud.content) return false;
    const merged = autoMerge(row.base, local, cloud.content);
    if (!merged || (!docHasAnyText(merged) && docHasAnyText(local))) return false;
    const prepared = prepareScriptWrite({ content: merged }).content;
    let applied = false;
    const next = await editOfflineScript([scope.key, row.projectId, row.scriptId], current => {
      // Only the copy this upload sent: a newer edit is merged on its own turn.
      if (!scope.isCurrent() || current?.state !== 'pending' || current.operation !== operation
        || current.inFlight?.operation !== operation) return current;
      // Opened while the cloud copy was being fetched: that editor holds the
      // text from before the merge, and its next autosave would undo it.
      if (scriptShowingNow(row.projectId, row.scriptId)) return current;
      applied = true;
      return {
        ...current, script: { ...current.script, content: prepared }, revision, base: cloud.content ?? undefined,
        operation: uuid(), inFlight: undefined, state: 'pending',
      };
    });
    if (!applied || !next || !scope.isCurrent()) {
      if (!applied) console.info('[cloud] left the merge of', row.scriptId, 'for the writer: it changed or was opened');
      return false;
    }
    console.info('[cloud] merged cloud changes into', row.scriptId);
    showStatus(next);
    wakeOfflineSync();
    return true;
  } catch (error) {
    console.warn('[cloud] could not merge with the cloud copy:', error);
    return false;
  }
}

/** What the merge dialog needs: the last synced copy, this device's and the
 * cloud's, and the cloud revision the merge is built on. */
export async function readOfflineCloudMerge(projectId, scriptId)


 {
  const scope = requireScope();
  const local = await readOfflineScript([scope.key, projectId, scriptId]);
  if (!local?.script.content) throw new Error(t('toolbar:status.save.cloudProblem'));
  const cloud = await cloudApi.getScript(projectId, scriptId, scope);
  assertCurrent(scope);
  if (!cloud.content) throw new Error(t('toolbar:status.save.cloudDeleted'));
  if (!cloud.content_revision) throw new Error(t('toolbar:status.save.cloudProblem'));
  mergedRevisions.set(statusKey(scope.key, projectId, scriptId), cloud.content_revision);
  return {
    base: local.base ?? null, device: local.script.content, cloud: cloud.content, title: cloud.meta.title,
    cloudRevision: cloud.content_revision,
  };
}

let timer;
let running = false;
let requested = false;

function wakeOfflineSync(delay = 0) {
  if (running) {
    requested = true;
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => { void flushOfflineScripts(); }, delay);
}

async function flushOfflineScripts() {
  const scope = scopeForCloud();
  if (!scope || !navigator.onLine) return;
  running = true;
  requested = false;
  let retry = false;
  const run = async () => {
    for (const row of await pendingOfflineScripts(scope.key)) {
      if (!scope.isCurrent()) break;
      if (await upload(scope, row)) retry = true;
    }
  };
  try {
    // Serialize drainers on the same device when Web Locks are available.
    // The server precondition and IndexedDB's CAS still protect older views.
    if (navigator.locks?.request) {
      await navigator.locks.request(`opendraft:offline-cloud:${scope.key}`, run);
    } else {
      await run();
    }
  } catch (error) {
    console.warn('[cloud] could not process offline saves:', error);
    retry = true;
  } finally {
    running = false;
    if (requested) wakeOfflineSync();
    else if (retry && scope.isCurrent()) wakeOfflineSync(30_000);
  }
}

/** Start once in the native editor app, after storage and settings are ready. */
export function startOfflineCloudSync() {
  if (!isNativeApp()) return;
  const wake = () => wakeOfflineSync();
  window.addEventListener('online', wake);
  window.addEventListener('focus', wake);
  observeScope();
  useSettingsStore.subscribe((state, previous) => {
    if (state.collabAuth === previous.collabAuth) return;
    const previousScope = scopeKey(previous.collabAuth);
    const current = observeScope();
    if (previousScope && previousScope !== current) {
      forgetStatus(previousScope);
      void clearSyncedOfflineData(previousScope).then(retained => {
        if (retained) showToast(t('toolbar:status.save.cloudSignOutPending'), 'info');
      }).catch(error => console.warn('[cloud] sign-out cleanup:', error));
    } else if (current) {
      for (const notify of listeners) notify();
    }
    wake();
  });
  wake();
}
