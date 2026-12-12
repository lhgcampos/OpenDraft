import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { expect } from "expect";
import {
  writeRecoverySnapshot,
  readRecoverySnapshot,
  readRecoverableSnapshot,
  clearRecoverySnapshot,
  recoverySlotKey,
  snapshotMatchesDocument
} from "./recoveryService.js";
let instance = 0;
const freshService = () => import(`./recoveryService.js?instance=${++instance}`);

const STORAGE_KEY = "opendraft:recovery";
const CONTENT = {
  type: "doc",
  content: [{ type: "action", content: [{ type: "text", text: "FADE IN:" }] }],
  _notes: [{ id: "n1", text: "a note" }]
};
describe("recoveryService", () => {
  beforeEach(() => {
    localStorage.clear();
    mock.method(console, "warn", () => {
    });
  });
  afterEach(() => {
    mock.restoreAll();
  });
  it("round-trips a snapshot", () => {
    expect(
      writeRecoverySnapshot({
        content: CONTENT,
        title: "My Script",
        projectId: "p1",
        scriptId: "s1"
      })
    ).toBe(true);
    const read = readRecoverySnapshot();
    expect(read).not.toBeNull();
    expect(read.title).toBe("My Script");
    expect(read.projectId).toBe("p1");
    expect(read.scriptId).toBe("s1");
    expect(read.content).toEqual(CONTENT);
    expect(typeof read.savedAt).toBe("number");
  });
  it("returns null when nothing was ever stored", () => {
    expect(readRecoverySnapshot()).toBeNull();
  });
  it("clears the snapshot", () => {
    writeRecoverySnapshot({ content: CONTENT, title: "x", projectId: null, scriptId: null });
    clearRecoverySnapshot();
    expect(readRecoverySnapshot()).toBeNull();
  });
  it("discards an unreadable snapshot instead of failing repeatedly", () => {
    localStorage.setItem(recoverySlotKey(), "{ not json");
    expect(readRecoverySnapshot()).toBeNull();
    expect(localStorage.getItem(recoverySlotKey())).toBeNull();
  });
  it("discards a snapshot written by an incompatible version", () => {
    localStorage.setItem(
      recoverySlotKey(),
      JSON.stringify({ version: 99, savedAt: Date.now(), content: CONTENT })
    );
    expect(readRecoverySnapshot()).toBeNull();
    expect(localStorage.getItem(recoverySlotKey())).toBeNull();
  });
  it("discards a snapshot with no usable content", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, savedAt: Date.now(), content: null })
    );
    expect(readRecoverySnapshot()).toBeNull();
  });
  it("refuses an oversized document and keeps the previous snapshot", () => {
    writeRecoverySnapshot({
      content: CONTENT,
      title: "Small",
      projectId: null,
      scriptId: null
    });
    const huge = { type: "doc", big: "x".repeat(4e6) };
    expect(
      writeRecoverySnapshot({ content: huge, title: "Huge", projectId: null, scriptId: null })
    ).toBe(false);
    expect(readRecoverySnapshot().title).toBe("Small");
  });
  it("reports failure rather than throwing when storage rejects the write", () => {
    const setItem = mock.method(localStorage, "setItem", () => {
      throw new Error("QuotaExceededError");
    });
    expect(
      writeRecoverySnapshot({ content: CONTENT, title: "t", projectId: null, scriptId: null })
    ).toBe(false);
    setItem.mock.restore();
  });
  describe("snapshotMatchesDocument", () => {
    const snap = (projectId, scriptId) => ({
      version: 1,
      savedAt: 0,
      title: "t",
      projectId,
      scriptId,
      content: CONTENT
    });
    it("matches a stored script by project and script id", () => {
      expect(snapshotMatchesDocument(snap("p1", "s1"), "p1", "s1")).toBe(true);
    });
    it("matches an unsaved document against an unsaved editor", () => {
      expect(snapshotMatchesDocument(snap(null, null), null, null)).toBe(true);
    });
    it("does not match a different script", () => {
      expect(snapshotMatchesDocument(snap("p1", "s1"), "p1", "s2")).toBe(false);
      expect(snapshotMatchesDocument(snap("p1", "s1"), null, null)).toBe(false);
      expect(snapshotMatchesDocument(snap(null, null), "p1", "s1")).toBe(false);
    });
  });
  describe("readRecoverableSnapshot", () => {
    it("does not offer back work from the current session", () => {
      writeRecoverySnapshot({ content: CONTENT, title: "In progress", projectId: null, scriptId: null });
      expect(readRecoverySnapshot()).not.toBeNull();
      expect(readRecoverableSnapshot()).toBeNull();
    });
    it("offers back work an earlier session left behind", async () => {
      const lastRun = await freshService();
      lastRun.writeRecoverySnapshot({
        content: CONTENT,
        title: "Before the crash",
        projectId: null,
        scriptId: null
      });
      const thisRun = await freshService();
      expect(thisRun.readRecoverableSnapshot()?.title).toBe("Before the crash");
    });
    it("offers back a snapshot written before sessions were tracked", () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          savedAt: Date.now(),
          title: "From an older build",
          projectId: null,
          scriptId: null,
          content: CONTENT
        })
      );
      expect(readRecoverableSnapshot()?.title).toBe("From an older build");
    });
  });
  describe("hasRecoverableSnapshot", () => {
    it("is false when nothing was stored", async () => {
      const svc = await freshService();
      expect(svc.hasRecoverableSnapshot()).toBe(false);
    });
    it("is false for work belonging to this session", async () => {
      const svc = await freshService();
      svc.writeRecoverySnapshot({ content: CONTENT, title: "x", projectId: null, scriptId: null });
      expect(svc.hasRecoverableSnapshot()).toBe(false);
    });
    it("is true for work an earlier session left behind", async () => {
      const lastRun = await freshService();
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "x", projectId: null, scriptId: null });
      const thisRun = await freshService();
      expect(thisRun.hasRecoverableSnapshot()).toBe(true);
    });
    it("is false once the prompt has already been shown", async () => {
      const lastRun = await freshService();
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "x", projectId: null, scriptId: null });
      const thisRun = await freshService();
      thisRun.markRecoveryPromptSeen();
      expect(thisRun.hasRecoverableSnapshot()).toBe(false);
    });
  });
  describe("offering another window snapshot after a relaunch", () => {
    const withLabel = async (label) => {
      window.openDraft = {
        label
      };
      return freshService();
    };
    afterEach(() => {
      delete window.openDraft;
    });
    it("offers the main window work to whichever window comes back first", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({
        content: CONTENT,
        title: "Left behind by main",
        projectId: null,
        scriptId: null
      });
      const thisRun = await withLabel("main-1");
      expect(thisRun.readRecoverableSnapshot()?.title).toBe("Left behind by main");
    });
    it("prefers this window own work over a sibling slot", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Main", projectId: null, scriptId: null });
      const lastRunSecond = await withLabel("main-1");
      lastRunSecond.writeRecoverySnapshot({ content: CONTENT, title: "Second", projectId: null, scriptId: null });
      const thisRun = await withLabel("main-1");
      expect(thisRun.readRecoverableSnapshot()?.title).toBe("Second");
    });
    it("does not offer the same snapshot to two windows of one run", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Only once", projectId: null, scriptId: null });
      const thisRun = await withLabel("main-1");
      expect(thisRun.readRecoverableSnapshot()?.title).toBe("Only once");
      expect(thisRun.readRecoverableSnapshot()).not.toBeNull();
      const sibling = await freshService();
      expect(sibling.readRecoverableSnapshot()).toBeNull();
    });
    it("re-offers a sibling snapshot whose claim went stale", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Stranded", projectId: null, scriptId: null });
      const interrupted = await withLabel("main-1");
      expect(interrupted.readRecoverableSnapshot()?.title).toBe("Stranded");
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      expect(stored.offeredBy).toBeTruthy();
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...stored, offeredAt: Date.now() - 10 * 6e4 })
      );
      const nextLaunch = await withLabel("main-1");
      expect(nextLaunch.readRecoverableSnapshot()?.title).toBe("Stranded");
    });
    it("still honours a claim made moments ago", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Only once", projectId: null, scriptId: null });
      const first = await withLabel("main-1");
      expect(first.readRecoverableSnapshot()?.title).toBe("Only once");
      const concurrent = await withLabel("main-2");
      expect(concurrent.readRecoverableSnapshot()).toBeNull();
    });
    it("re-offers a snapshot claimed by a version that did not stamp a time", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Legacy", projectId: null, scriptId: null });
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...stored, offeredBy: "a-run-that-is-long-gone" })
      );
      const thisRun = await withLabel("main-1");
      expect(thisRun.readRecoverableSnapshot()?.title).toBe("Legacy");
    });
    it("clears the slot it offered, not just its own", async () => {
      const lastRun = await withLabel("main");
      lastRun.writeRecoverySnapshot({ content: CONTENT, title: "Left behind", projectId: null, scriptId: null });
      const thisRun = await withLabel("main-1");
      expect(thisRun.readRecoverableSnapshot()).not.toBeNull();
      thisRun.clearRecoverySnapshot();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(thisRun.readRecoverableSnapshot()).toBeNull();
    });
  });
  describe("per-window slots", () => {
    const withLabel = async (label) => {
      window.openDraft = {
        label
      };
      return freshService();
    };
    const write = (svc, title) => svc.writeRecoverySnapshot({ content: CONTENT, title, projectId: null, scriptId: null });
    afterEach(() => {
      delete window.openDraft;
    });
    it("keeps the main window on the unsuffixed slot", async () => {
      const svc = await withLabel("main");
      expect(write(svc, "Main window")).toBe(true);
      expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    });
    it("gives a second window its own slot", async () => {
      const svc = await withLabel("main-1");
      expect(write(svc, "Second window")).toBe(true);
      expect(localStorage.getItem(`${STORAGE_KEY}:main-1`)).not.toBeNull();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
    it("does not clear another window snapshot when this one saves", async () => {
      const main = await withLabel("main");
      write(main, "Main window");
      const second = await withLabel("main-1");
      write(second, "Second window");
      second.clearRecoverySnapshot();
      expect(second.readRecoverySnapshot()).toBeNull();
      const survivor = await withLabel("main");
      expect(survivor.readRecoverySnapshot()?.title).toBe("Main window");
    });
  });
  describe("per-tab slots in the browser", () => {
    const write = (svc, title) => svc.writeRecoverySnapshot({ content: CONTENT, title, projectId: null, scriptId: null });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
    const open = [];
    afterEach(() => {
      for (const tab of open.splice(0)) tab.closeRecoveryPresence();
    });
    const newTab = async () => {
      sessionStorage.clear();
      const tab = await freshService();
      open.push(tab);
      return tab;
    };
    const reloadTab = async () => {
      const tab = await freshService();
      open.push(tab);
      return tab;
    };
    it("gives a tab a slot of its own rather than the shared one", async () => {
      const tab = await newTab();
      expect(write(tab, "First tab")).toBe(true);
      expect(tab.recoverySlotKey()).toMatch(/^opendraft:recovery:tab-/);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
    it("comes back to the same slot after a reload", async () => {
      const tab = await newTab();
      write(tab, "Before the reload");
      const slot = tab.recoverySlotKey();
      const reloaded = await reloadTab();
      expect(reloaded.recoverySlotKey()).toBe(slot);
      expect(reloaded.readRecoverableSnapshot()?.title).toBe("Before the reload");
    });
    it("does not overwrite what another tab is protecting", async () => {
      const first = await newTab();
      write(first, "Unsaved work in the first tab");
      const firstSlot = first.recoverySlotKey();
      const second = await newTab();
      write(second, "A script imported in the second tab");
      expect(second.recoverySlotKey()).not.toBe(firstSlot);
      const survivor = JSON.parse(localStorage.getItem(firstSlot) || "null");
      expect(survivor?.title).toBe("Unsaved work in the first tab");
    });
    it("steps over a slot a duplicated tab brought with it", async () => {
      mock.timers.enable({ apis: ["Date"] });
      try {
        const start = (/* @__PURE__ */ new Date("2026-01-01T00:00:00Z")).getTime();
        mock.timers.setTime(start);
        const first = await newTab();
        write(first, "Unsaved work in the first tab");
        const firstSlot = first.recoverySlotKey();
        mock.timers.setTime(start + 5e3);
        const duplicate = await freshService();
        open.push(duplicate);
        mock.timers.setTime(start + 15e3);
        write(first, "Unsaved work in the first tab");
        write(duplicate, "The duplicate");
        expect(duplicate.recoverySlotKey()).not.toBe(firstSlot);
        expect(JSON.parse(localStorage.getItem(firstSlot) || "null")?.title).toBe("Unsaved work in the first tab");
        expect(JSON.parse(localStorage.getItem(duplicate.recoverySlotKey()) || "null")?.title).toBe("The duplicate");
      } finally {
        mock.timers.reset();
      }
    });
    it("still offers back work left by a tab that is gone", async () => {
      const first = await newTab();
      write(first, "Left behind by a closed tab");
      first.closeRecoveryPresence();
      const second = await newTab();
      await settle();
      write(second, "This tab");
      expect(second.readRecoverableSnapshot()?.title).toBe("Left behind by a closed tab");
    });
    it("does not offer back work another open tab is looking after", async () => {
      const first = await newTab();
      write(first, "Being edited in the first tab right now");
      const second = await newTab();
      await settle();
      expect(second.readRecoverableSnapshot()).toBeNull();
      expect(second.hasRecoverableSnapshot()).toBe(false);
    });
    it("offers that same work back once the tab holding it has gone", async () => {
      const first = await newTab();
      write(first, "Unsaved when the tab went away");
      const second = await newTab();
      await settle();
      expect(second.readRecoverableSnapshot()).toBeNull();
      first.closeRecoveryPresence();
      const third = await newTab();
      await settle();
      expect(third.readRecoverableSnapshot()?.title).toBe("Unsaved when the tab went away");
    });
    it("falls back to how fresh the work is when tabs cannot be asked", async () => {
      const real = globalThis.BroadcastChannel;
      try {
        const first = await newTab();
        write(first, "Fresh work from somewhere");
        first.closeRecoveryPresence();
        delete globalThis.BroadcastChannel;
        const second = await newTab();
        await settle();
        expect(second.readRecoverableSnapshot()).toBeNull();
      } finally {
        globalThis.BroadcastChannel = real;
      }
    });
    it("falls back to the shared slot when sessionStorage is unavailable", async () => {
      const spy = mock.method(sessionStorage, "getItem", () => {
        throw new Error("storage disabled");
      });
      try {
        const svc = await freshService();
        expect(svc.recoverySlotKey()).toBe(STORAGE_KEY);
      } finally {
        spy.mock.restore();
      }
    });
    it("frees the oldest stranded snapshot rather than leave the open document unprotected", async () => {
      const stale = await newTab();
      write(stale, "Old and never answered for");
      const staleSlot = stale.recoverySlotKey();
      const aged = JSON.parse(localStorage.getItem(staleSlot));
      aged.savedAt = Date.now() - 7 * 24 * 60 * 60 * 1e3;
      localStorage.setItem(staleSlot, JSON.stringify(aged));
      const live = await newTab();
      const liveSlot = live.recoverySlotKey();
      let full = true;
      const setItem = localStorage.setItem.bind(localStorage);
      const spy = mock.method(localStorage, "setItem", (key, value) => {
        if (full && key === liveSlot) {
          full = false;
          throw new Error("QuotaExceededError");
        }
        setItem(key, value);
      });
      try {
        expect(write(live, "The document being typed")).toBe(true);
      } finally {
        spy.mock.restore();
      }
      expect(localStorage.getItem(staleSlot)).toBeNull();
      expect(JSON.parse(localStorage.getItem(liveSlot) || "null")?.title).toBe("The document being typed");
    });
  });
});
