import { libraryBridge } from '../desktop/library.js';

import { docHasAnyText } from '../utils/docText.js';
import { looksLikeTreatment, normalizeFormat } from '../utils/scriptFormat.js';
import { prepareReviewSave } from '../utils/reviewSave.js';


export async function readBinding(projectId) {
  return libraryBridge().librarySyncBinding({ projectId });
}

export async function activeBindings(scope) {
  return libraryBridge().librarySyncBindings({ scope });
}

export async function enableBinding(projectId, scope, bindingId, generation) {
  return libraryBridge().librarySyncEnable({ projectId, scope, bindingId, generation });
}

export async function disableBinding(projectId, generation) {
  return libraryBridge().librarySyncDisable({ projectId, generation });
}

export async function updateBinding(binding, lastSynced) {
  return libraryBridge().librarySyncPublished({ binding, lastSynced });
}

export async function projectHasLinkedScripts(projectId) {
  return (await libraryBridge().libraryLinkList({ projectId })).length > 0;
}

export async function readScriptBases(projectId) {
  return libraryBridge().librarySyncScriptBases({ projectId });
}

/** The body last acknowledged by the cloud, for a three-way merge, or null. */
export async function readScriptBaseContent(projectId, scriptId) {
  return libraryBridge().librarySyncScriptBaseContent({ projectId, scriptId });
}

/** Records a cloud acknowledgment for that counterpart, even after Stop. */
export async function rememberScriptBase(
  binding, base,
  content,
) {
  return libraryBridge().librarySyncRememberScriptBase({ binding, base, content });
}

export async function rememberBaseTitle(binding, scriptId, title) {
  return libraryBridge().librarySyncRememberTitle({ binding, scriptId, title });
}

/** Record a pending upload before sending it. */
export async function noteUploadHash(binding, scriptId, hash) {
  return libraryBridge().librarySyncNoteUpload({ binding, scriptId, hash });
}

/** A tombstone keeps a deletion on one side from conflicting with the other. */
export async function tombstoneScript(binding, scriptId, side) {
  return libraryBridge().librarySyncTombstoneScript({ binding, scriptId, side });
}

export async function forgetScriptBase(binding, scriptId) {
  return libraryBridge().librarySyncForgetScript({ binding, scriptId });
}

export async function restartBinding(projectId, scope, bindingId, generation) {
  return libraryBridge().librarySyncRestart({ projectId, scope, bindingId, generation });
}

export async function readDeviceContent(projectId, scriptId) {
  return libraryBridge().librarySyncReadDeviceContent({ projectId, scriptId });
}

/** Replace the exact body read before the request if the binding remains current. */
export async function pullDeviceContent(
  binding, meta, remote,
  original,
  stillOpening = () => true,
) {
  const format = normalizeFormat(meta.format);
  const treatment = format === 'treatment';
  if (!remote) return false;
  if (treatment ? !looksLikeTreatment(remote) && docHasAnyText(remote) : looksLikeTreatment(remote)) {
    console.warn('[cloud] refused a body that is not a', treatment ? 'treatment' : 'screenplay', 'for', meta.id);
    return false;
  }
  if (!docHasAnyText(remote) && docHasAnyText(original?.content)) return false;
  const body = prepareReviewSave(remote);
  if (!stillOpening()) return false;
  return libraryBridge().librarySyncPullDeviceContent({ binding, meta: { ...meta, format }, body, original });
}


export async function readProjectSyncBases(projectId) {
  return libraryBridge().librarySyncProjectBases({ projectId });
}

export async function rememberProjectSyncBases(binding, bases) {
  return libraryBridge().librarySyncRememberProjectBases({ binding, bases });
}

/** The project's location list exactly as stored, for a conditional write. */
export async function readDeviceLocationsRaw(projectId) {
  const locations = await libraryBridge().libraryLocationRead({ projectId });
  return locations === null ? null : JSON.stringify(locations);
}

export async function writeDeviceLocations(projectId, original, next) {
  return libraryBridge().libraryLocationWrite({ projectId, original, locations: next });
}

export async function readSyncAttempts(projectId) {
  return libraryBridge().librarySyncAttempts({ projectId });
}

export async function writeSyncAttempt(projectId, record) {
  return libraryBridge().librarySyncWriteAttempt({ projectId, record });
}

export async function clearSyncAttempt(projectId, item) {
  return libraryBridge().librarySyncClearAttempt({ projectId, item });
}
