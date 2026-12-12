/** A base that records a cloud acknowledgement. A row may instead be only a note
 * that an upload was started, or a tombstone. */
export function isRealBase(base) {
  return !!base && !base.deleted && !!base.cloud_revision;
}


/** What a screenplay's presence on each side means, given what was last synced. */
export function classifyPresence(base, hasDevice, hasCloud) {
  if (!base) return { action: 'continue', base };
  if (!hasDevice && !hasCloud) return { action: 'forget' };
  if (base.deleted) {
    // Back on both sides: treat it as new, so differing copies surface as a conflict.
    if (hasDevice && hasCloud) return { action: 'continue', base: undefined, forget: true };
    return { action: 'settled' };
  }
  if (hasDevice && hasCloud) return { action: 'continue', base };
  if (!isRealBase(base)) return { action: 'continue', base: undefined };
  return { action: 'tombstone', side: hasDevice ? 'cloud' : 'device' };
}


/** The base to compare against. When the cloud holds exactly the text an earlier
 * upload was sending, that upload was applied and only its reply was lost, so
 * the cloud copy is this device's own earlier text and not another device's. */
export function effectiveBase(
  base, remote, deviceUpdated,
) {
  const real = isRealBase(base) ? base : undefined;
  if (base?.sending_hash && base.sending_hash === remote.hash && real?.content_hash !== remote.hash) {
    return {
      script_id: base.script_id, content_hash: remote.hash, cloud_revision: remote.revision,
      device_updated: real?.device_updated ?? deviceUpdated, cloud_updated: remote.updated,
      deleted: '', sending_hash: '',
    };
  }
  return real;
}

/** Changed on both sides: the only screenplay issue. A screenplay that was refused
 * or could not be sent is a counted item (syncAttempts), listed in Sync issues. */


/** The project-level state is the most serious of its screenplays'. A
 * screenplay that only waits to be opened is in step as far as syncing goes. */
export function projectState(verdicts) {
  const all = new Set(verdicts);
  if (all.has('conflict')) return 'conflict';
  if (all.has('problem') || all.has('quota')) return 'problem';
  if (all.has('pending')) return 'pending';
  return 'synced';
}

/** The remembered answer for a screenplay is still valid while neither side has changed. */


export function reusable(
  remembered, device, cloud, now,
) {
  if (!remembered || remembered.device !== (device ?? '') || remembered.cloud !== (cloud ?? '')) return null;
  return now < remembered.until ? remembered.verdict : null;
}

/** A conflict or an unread newer cloud copy stays true until a side changes. A
 * refused quota may clear when the writer upgrades or frees space, so it is asked again. */
export function rememberFor(verdict, now) {
  if (verdict === 'conflict' || verdict === 'open') return Infinity;
  if (verdict === 'quota') return now + 10 * 60_000;
  return null;
}
