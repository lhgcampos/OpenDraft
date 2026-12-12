import {
  applyLocationUpdate,
  buildLocation,
  discoverNewLocations,
  newLocationId,
  sanitizeLocations,
} from '../utils/locationData.js';


export function createLocationApi(store) {
  // A project's list is one stored value, so every change is read–modify–write.
  // Running them one at a time keeps two quick changes (two photos added in a
  // row) from each writing back a list that lacks the other's.
  const tails = new Map();
  function inTurn(projectId, task) {
    const run = (tails.get(projectId) ?? Promise.resolve()).then(task, task);
    tails.set(projectId, run.catch(() => undefined));
    return run;
  }

  const load = async (projectId) =>
    sanitizeLocations(await store.read(projectId));

  const now = () => new Date().toISOString();

  function revise(projectId, change
) {
    return inTurn(projectId, async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const previous = await store.read(projectId);
        const { result, next } = await change(sanitizeLocations(previous));
        if (!next || await store.write(projectId, next, previous) !== false) return result;
      }
      throw new Error('Locations changed repeatedly while saving');
    });
  }

  return {
    listLocations: (projectId) =>
      inTurn(projectId, () => load(projectId)),

    createLocation: (
      projectId,
      data,
    ) =>
      revise(projectId, locations => {
        const created = buildLocation(data, newLocationId(), now());
        return { result: created, next: [...locations, created] };
      }),

    updateLocation: (
      projectId,
      locId,
      data,
    ) =>
      revise(projectId, locations => {
        const index = locations.findIndex((l) => l.id === locId);
        if (index < 0) throw new Error(`Location not found: ${locId}`);
        const updated = applyLocationUpdate(locations[index], data, now());
        const next = locations.slice();
        next[index] = updated;
        return { result: updated, next };
      }),

    deleteLocation: (projectId, locId) =>
      revise(projectId, locations => {
        const next = locations.filter((l) => l.id !== locId);
        if (next.length === locations.length) throw new Error(`Location not found: ${locId}`);
        // i18n-ignore status payload returned by the storage layer, never shown
        return { result: { message: 'ok' }, next };
      }),

    discoverLocations: (
      projectId,
    ) =>
      revise(projectId, async locations => {
        const docs = await store.scriptDocs(projectId);
        const result = discoverNewLocations(locations, docs, newLocationId, now());
        return { result, next: result.discovered > 0 ? result.locations : undefined };
      }),
  };
}

// ── Fallback storages ────────────────────────────────────────────────────────
// Both degraded modes keep their index in localStorage, so locations sit there
// too, one key per project. The lists are small text; photos stay assets.

const browserKey = (projectId) => `opendraft:locations:${projectId}`;

/** A LocationStore kept in localStorage, for the two fallback storages. */
export function browserLocationStore(
  scriptDocs,
) {
  return {
    read: async (projectId) => {
      const raw = localStorage.getItem(browserKey(projectId));
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch (err) {
        console.warn(`[locations] stored list for ${projectId} is unreadable:`, err);
        return null;
      }
    },
    write: async (projectId, locations) => {
      try {
        localStorage.setItem(browserKey(projectId), JSON.stringify(locations));
      } catch (err) {
        // Surface it: a swallowed quota error would look like a saved change.
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Local storage save failed: ${msg}`);
      }
    },
    scriptDocs,
  };
}

/** Drop a deleted project's locations from localStorage. */
export function forgetBrowserLocations(projectId) {
  try {
    localStorage.removeItem(browserKey(projectId));
  } catch (err) {
    console.warn(`[locations] could not clear locations for ${projectId}:`, err);
  }
}
