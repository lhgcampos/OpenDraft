/**
 * Writing goals, the words-written history and the running sprint
 * (utils/writingGoals). Goals and history are kept in this device's
 * localStorage only; the session and the sprint last until the app closes.
 */
import { create } from 'zustand';
import {
  applyCount, dayKey, normalizeGoals, normalizeHistory, DEFAULT_GOALS,

} from '../utils/writingGoals.js';

const STORAGE_KEY_GOALS = 'opendraft:writingGoals';
const STORAGE_KEY_HISTORY = 'opendraft:writingHistory';

function load(key, normalize, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalize(JSON.parse(raw)) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}


export const useWritingGoalsStore = create((set, get) => ({
  goals: load(STORAGE_KEY_GOALS, normalizeGoals, DEFAULT_GOALS),
  setGoals: (patch) => {
    const goals = normalizeGoals({ ...get().goals, ...patch });
    save(STORAGE_KEY_GOALS, goals);
    set({ goals });
  },
  history: load(STORAGE_KEY_HISTORY, normalizeHistory, {}),
  session: { words: 0, pages: 0 },
  sprint: null,
  baseline: null,

  recordCount: (scriptKey, words, pages, now = new Date()) => {
    const s = get();
    const prev = { history: s.history, session: s.session, sprint: s.sprint, baseline: s.baseline };
    const next = applyCount(prev, scriptKey, words, pages, dayKey(now));
    if (next === prev) return;
    if (next.history !== prev.history) save(STORAGE_KEY_HISTORY, next.history);
    set(next);
  },

  startSprint: (minutes, noBackspace, now = Date.now()) => {
    const durationMs = Math.max(1, Math.round(minutes)) * 60_000;
    set({ sprint: { endsAt: now + durationMs, durationMs, words: 0, noBackspace } });
  },
  endSprint: () => {
    const sprint = get().sprint;
    set({ sprint: null });
    return sprint;
  },

  dialogOpen: false,
  setDialogOpen: (open) => set({ dialogOpen: open }),
}));
