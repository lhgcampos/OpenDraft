/**
 * The shooting schedule: the script's scenes grouped into shoot days, in the
 * order they will be shot, with each scene's length in eighths of a page.
 *
 * A day lists its scenes by the scene heading's stable id (`sceneUid`, as Beat
 * Board links use — utils/beatScenes), so renumbering, moving or editing a
 * scene keeps it on its day. A scene that is deleted leaves its id behind and
 * reads as missing until the writer removes it; undoing the deletion brings it
 * back. Saved with the script as `_shootingSchedule` (utils/saveContent).
 *
 * It is not written to .fdx or .fountain: `sceneUid` does not survive either
 * format, so a schedule carried through one would point at no scene. An
 * import starts with none (resetStoresForImport).
 */
import { uuid } from './uuid.js';


/** A schedule as a file or a collaborator sent it, made safe to use. */
export function normalizeSchedule(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const days = [];
  for (const day of raw) {
    if (!day || typeof day !== 'object') continue;
    const d = day ;
    const id = typeof d.id === 'string' && d.id ? d.id : uuid();
    // A scene is shot on one day: a second listing of it is dropped.
    const sceneIds = (Array.isArray(d.sceneIds) ? d.sceneIds : [])
      .filter((s) => typeof s === 'string' && !!s && !seen.has(s));
    sceneIds.forEach((s) => seen.add(s));
    days.push({
      id,
      label: typeof d.label === 'string' ? d.label : '',
      date: typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : '',
      sceneIds,
    });
  }
  return days;
}

export const newShootDay = () => ({ id: uuid(), label: '', date: '', sceneIds: [] });

/** The schedule with the scene on `dayId`, at the end, and off any other day. */
export function assignScene(days, sceneId, dayId) {
  return days.map((day) => {
    const without = day.sceneIds.filter((s) => s !== sceneId);
    return { ...day, sceneIds: day.id === dayId ? [...without, sceneId] : without };
  });
}

/** Move one item of a list by `delta` places, staying inside it. */
export function moveItem(list, index, delta) {
  const to = Math.max(0, Math.min(list.length - 1, index + delta));
  if (to === index || index < 0 || index >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

/** A scene as the schedule shows it. */


/** The schedule laid out against the script: each day's scenes, and those on no day. */
export function layOutSchedule(days, scenes) {
  const byUid = new Map(scenes.filter((s) => s.uid).map((s) => [s.uid , s]));
  const placed = new Set();
  const laidOut = days.map((day, i) => {
    const found = [];
    const missing = [];
    for (const id of day.sceneIds) {
      const scene = byUid.get(id);
      if (scene) { found.push(scene); placed.add(id); } else missing.push(id);
    }
    return { day, number: i + 1, scenes: found, missing, eighths: found.reduce((n, s) => n + s.eighths, 0) };
  });
  return { days: laidOut, unscheduled: scenes.filter((s) => !s.uid || !placed.has(s.uid)) };
}
