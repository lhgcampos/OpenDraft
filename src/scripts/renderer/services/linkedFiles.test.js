import { useExternalSaveReview } from "./externalSave.js";
import { describe, it, beforeEach, mock } from "node:test";
import { expect } from "expect";
import { api } from "./api.js";
const fs = {
  files: new Map(),
  dirs: new Set(),
  offline: new Set(),
  clock: 1e3
};
function dirOf(path) {
  return path.slice(0, path.lastIndexOf("/"));
}
function checkOnline(path) {
  for (const root of fs.offline) {
    if (path === root || path.startsWith(`${root}/`)) throw new Error(`${path}: network path not found`);
  }
}
function touch(path, text) {
  fs.clock += 10;
  fs.files.set(path, { text, mtime: fs.clock });
  fs.dirs.add(dirOf(path));
}
const writeDocumentText = mock.fn(async ({ path, contents }) => {
  checkOnline(path);
  touch(path, contents);
});

const documentBridge = {
  platform: 'darwin',
  async statDocumentPath({ path }) {
    checkOnline(path);
    const file = fs.files.get(path);
    if (file) return { exists: true, is_dir: false, size: file.text.length, modified_ms: file.mtime };
    if (fs.dirs.has(path)) return { exists: true, is_dir: true, size: 0, modified_ms: 0 };
    return { exists: false, is_dir: false, size: 0, modified_ms: 0 };
  },
  async readDocumentText({ path }) {
    checkOnline(path);
    const file = fs.files.get(path);
    if (!file) throw new Error(`Failed to read ${path}`);
    return file.text;
  },
  writeDocumentText,
  async listDocumentDirectory({ path }) {
    checkOnline(path);
    return [...fs.files.entries()].filter(([filename]) => dirOf(filename) === path)
      .map(([filename, file]) => ({
        name: filename.slice(path.length + 1), path: filename, is_dir: false,
        size: file.text.length, modified_ms: file.mtime,
      }));
  },
  async ensureDocumentDirectory({ path }) {
    checkOnline(path);
    fs.dirs.add(path);
  },
  async probeDocumentDirectory({ path }) {
    checkOnline(path);
    return { exists: fs.dirs.has(path), is_dir: true, writable: true, error: null };
  },
  async renameDocumentPath({ from, to }) {
    checkOnline(from);
    const file = fs.files.get(from);
    if (!file) throw new Error('missing');
    if (fs.files.has(to)) throw new Error('exists');
    fs.files.delete(from);
    fs.files.set(to, file);
  },
  async deleteDocumentFile({ path }) {
    checkOnline(path);
    fs.files.delete(path);
  },
};

const tables = { links: new Map(), ignores: new Map() };
const libraryBridge = {
  libraryPing: async () => {
  },
  libraryLinkList: async ({ scriptId, projectId, pending } = {}) => [...tables.links.values()].filter((link) => (!scriptId || link.scriptId === scriptId) && (!projectId || link.projectId === projectId) && (!pending || link.pending)).map((link) => ({ ...link })),
  libraryLinkRecord: async ({ link }) => {
    tables.links.set(link.scriptId, { ...link });
  },
  libraryLinkDelete: async ({ scriptId }) => {
    tables.links.delete(scriptId);
  },
  libraryFolderIgnores: async ({ projectId }) => [...tables.ignores.get(projectId) ?? []],
  libraryFolderIgnoreUpdate: async ({ projectId, name, forget }) => {
    if (!name) {
      tables.ignores.delete(projectId);
      return;
    }
    const names = tables.ignores.get(projectId) ?? new Set();
    if (forget) names.delete(name.toLowerCase());
    else names.add(name.toLowerCase());
    tables.ignores.set(projectId, names);
  }
};
const lib = {
  projects: new Map(),
  scripts: new Map(),
  checkins: [],
  nextId: 1
};
function meta(id, s) {
  return {
    id,
    title: s.title,
    author: "",
    format: s.format,
    created_at: "",
    updated_at: "",
    page_count: 0,
    size_bytes: 0,
    color: "",
    pinned: false,
    sort_order: 0,
    preview: ""
  };
}
const fakeApi = {
  async getProject(id) {
    const p = lib.projects.get(id);
    if (!p) throw new Error("no project");
    return { ...p, properties: { ...p.properties }, created_at: "", updated_at: "", color: "", pinned: false, sort_order: 0 };
  },
  async updateProject(id, data) {
    const p = lib.projects.get(id);
    if (data.properties) p.properties = { ...p.properties, ...data.properties };
    return fakeApi.getProject(id);
  },
  async createProject(name) {
    const id = `p${lib.nextId++}`;
    lib.projects.set(id, { id, name, properties: {} });
    return fakeApi.getProject(id);
  },
  async deleteProject(id) {
    lib.projects.delete(id);
    return { message: "deleted" };
  },
  async listScripts(projectId) {
    return [...lib.scripts.entries()].filter(([, s]) => s.projectId === projectId).map(([id, s]) => meta(id, s));
  },
  async getScript(projectId, scriptId) {
    const s = lib.scripts.get(scriptId);
    if (!s || s.projectId !== projectId) throw new Error("no script");
    return { meta: meta(scriptId, s), content: s.content };
  },
  async saveScript(_projectId, scriptId, data) {
    const s = lib.scripts.get(scriptId);
    if (data.title !== void 0) s.title = data.title;
    if (data.content !== void 0) s.content = data.content;
    return { meta: meta(scriptId, s), content: s.content };
  },
  async createScript(projectId, data) {
    const id = `s${lib.nextId++}`;
    lib.scripts.set(id, { projectId, title: data.title, format: data.format ?? "screenplay", content: data.content ?? null });
    return { meta: meta(id, lib.scripts.get(id)), content: data.content ?? null };
  },
  async checkin(_projectId, message) {
    lib.checkins.push(message);
    return {};
  }
};
window.openDraft = { ...documentBridge, ...libraryBridge };
Object.assign(api, fakeApi);
const lf = await import("./linkedFiles.js");
const { useLinkedFileStore } = await import("../stores/linkedFileStore.js");
function waitForReview() {
  if (useExternalSaveReview.getState().queue.length) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useExternalSaveReview.subscribe((state) => {
      if (state.queue.length) {
        unsubscribe();
        resolve();
      }
    });
  });
}
const FOLDER = "/raid/MyFilm/scripts";
function doc(text, extra = {}) {
  return {
    type: "doc",
    content: [
      { type: "sceneHeading", content: [{ type: "text", text: "INT. ROOM - DAY" }] },
      { type: "action", content: [{ type: "text", text }] }
    ],
    ...extra
  };
}
async function folderProject(format = "odraft") {
  const p = await fakeApi.createProject("My Film");
  fs.dirs.add(FOLDER);
  await lf.attachProjectFolder(p.id, FOLDER, format);
  return p.id;
}
async function newScript(projectId, title, content) {
  const created = await fakeApi.createScript(projectId, { title, content });
  await lf.afterScriptCreated(projectId, { id: created.meta.id, title, format: "screenplay", content });
  return created.meta.id;
}
async function save(projectId, scriptId, data) {
  const before = lib.scripts.get(scriptId).title;
  const res = await fakeApi.saveScript(projectId, scriptId, data);
  await lf.afterScriptSaved(projectId, scriptId, {
    title: res.meta.title,
    titleChanged: res.meta.title !== before,
    contentChanged: data.content !== void 0,
    content: res.content
  });
}
const pendingAnswers = [];
function answerNextConflict(choice) {
  const unsub = useLinkedFileStore.subscribe((s) => {
    if (s.conflict) {
      unsub();
      queueMicrotask(() => useLinkedFileStore.getState().answerConflict(choice));
    }
  });
  pendingAnswers.push(unsub);
}
beforeEach(() => {
  while (pendingAnswers.length) pendingAnswers.pop()();
  fs.files.clear();
  fs.dirs.clear();
  fs.offline.clear();
  tables.links.clear();
  tables.ignores.clear();
  lib.projects.clear();
  lib.scripts.clear();
  lib.checkins = [];
  useLinkedFileStore.setState({ byScript: {}, conflict: null, openScriptFile: null });
  writeDocumentText.mock.resetCalls();
  localStorage.removeItem("opendraft:linkedOwnWrites");
  useExternalSaveReview.setState({ queue: [] });
});
describe("a project kept in a folder", () => {
  it("gives each new script a file of its own, never reusing a name", async () => {
    const pid = await folderProject("fountain");
    const a = await newScript(pid, "Pilot", doc("one"));
    const b = await newScript(pid, "Pilot", doc("two"));
    expect((await lf.getLink(a))?.path).toBe(`${FOLDER}/Pilot.fountain`);
    expect((await lf.getLink(b))?.path).toBe(`${FOLDER}/Pilot 2.fountain`);
    expect(fs.files.get(`${FOLDER}/Pilot.fountain`)?.text).toContain("one");
  });
  it("writes every save to the file, and follows a rename", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("draft one"));
    await save(pid, id, { content: doc("draft two") });
    expect(fs.files.get(`${FOLDER}/Pilot.odraft`)?.text).toContain("draft two");
    await save(pid, id, { title: "Episode 1" });
    expect(fs.files.has(`${FOLDER}/Pilot.odraft`)).toBe(false);
    expect(fs.files.get(`${FOLDER}/Episode 1.odraft`)?.text).toContain("draft two");
    expect((await lf.getLink(id))?.path).toBe(`${FOLDER}/Episode 1.odraft`);
  });
  it("does not reformat a file a save leaves unchanged \u2014 opening a script must not touch it", async () => {
    const pid = await folderProject("fountain");
    const original = "Title: Cave\nAuthor: Someone\n\nINT. CAVE - NIGHT\n\nDark.\n";
    touch(`${FOLDER}/Cave.fountain`, original);
    await lf.scanProjectFolder(pid);
    const [cave] = await fakeApi.listScripts(pid);
    await save(pid, cave.id, { content: structuredClone(lib.scripts.get(cave.id).content) });
    expect(fs.files.get(`${FOLDER}/Cave.fountain`)?.text).toBe(original);
    const edited = structuredClone(lib.scripts.get(cave.id).content);
    edited.content.push({ type: "action", content: [{ type: "text", text: "Water drips." }] });
    await save(pid, cave.id, { content: edited });
    expect(fs.files.get(`${FOLDER}/Cave.fountain`)?.text).toBe(original);
    expect((await lf.getLink(cave.id))?.pending).toBe(true);
    expect((await lf.getLink(cave.id))?.lastError).toContain("review");
  });
  it("reviews an explicit save over a file it found in the folder, and keeps it unchanged when cancelled", async () => {
    const pid = await folderProject("fountain");
    touch(`${FOLDER}/Found.fountain`, "INT. CAVE - NIGHT\n\nWritten elsewhere.\n");
    await lf.scanProjectFolder(pid);
    const [found] = await fakeApi.listScripts(pid);
    const original = fs.files.get(`${FOLDER}/Found.fountain`).text;
    await save(pid, found.id, { content: doc("edited in OpenDraft") });
    expect(useExternalSaveReview.getState().queue).toHaveLength(0);
    expect(fs.files.get(`${FOLDER}/Found.fountain`).text).toBe(original);
    expect((await lf.getLink(found.id))?.pending).toBe(true);
    const pending = lf.saveLinkedFileWithReview(pid, found.id);
    await waitForReview();
    useExternalSaveReview.getState().answer("cancel");
    expect(await pending).toBe("pending");
    expect(fs.files.get(`${FOLDER}/Found.fountain`).text).toBe(original);
  });
  it("asks once for a found file; later saves go straight through without another backup", async () => {
    const pid = await folderProject("fountain");
    touch(`${FOLDER}/Found.fountain`, "INT. CAVE - NIGHT\n\nWritten elsewhere.\n");
    await lf.scanProjectFolder(pid);
    const [found] = await fakeApi.listScripts(pid);
    await save(pid, found.id, { content: doc("first edit") });
    const first = lf.saveLinkedFileWithReview(pid, found.id);
    await waitForReview();
    useExternalSaveReview.getState().answer("overwrite");
    expect(await first).toBe("written");
    const firstWrite = writeDocumentText.mock.calls.map(call => call.arguments[0]).at(-1);
    expect(firstWrite).toMatchObject({ backup: true });
    writeDocumentText.mock.resetCalls();
    await save(pid, found.id, { content: doc("second edit") });
    expect(useExternalSaveReview.getState().queue).toHaveLength(0);
    expect(fs.files.get(`${FOLDER}/Found.fountain`).text).toContain("second edit");
    const writes = writeDocumentText.mock.calls.map(call => call.arguments[0]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ backup: false });
  });
  it("saves a Fountain file OpenDraft created without asking or backing it up", async () => {
    const pid = await folderProject("fountain");
    const id = await newScript(pid, "Pilot", doc("original"));
    writeDocumentText.mock.resetCalls();
    await save(pid, id, { content: doc("edited in OpenDraft") });
    expect(useExternalSaveReview.getState().queue).toHaveLength(0);
    expect(fs.files.get(`${FOLDER}/Pilot.fountain`).text).toContain("edited in OpenDraft");
    expect((await lf.getLink(id))?.pending).toBe(false);
    const writes = writeDocumentText.mock.calls.map(call => call.arguments[0]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ backup: false });
  });
  it("asks again once something else has changed a file OpenDraft wrote", async () => {
    const pid = await folderProject("fountain");
    const id = await newScript(pid, "Pilot", doc("original"));
    touch(`${FOLDER}/Pilot.fountain`, "INT. ROOM - DAY\n\nChanged in another app.\n");
    await save(pid, id, { content: doc("restored") });
    expect(fs.files.get(`${FOLDER}/Pilot.fountain`).text).toContain("Changed in another app.");
  });
  it("adds files dropped into the folder, but not one the writer removed from the project", async () => {
    const pid = await folderProject();
    touch(`${FOLDER}/Found.fountain`, "INT. CAVE - NIGHT\n\nDark.\n");
    const scan = await lf.scanProjectFolder(pid);
    expect(scan.added).toBe(1);
    const [found] = await fakeApi.listScripts(pid);
    expect(found.title).toBe("Found");
    lib.scripts.delete(found.id);
    await lf.afterScriptDeleted(pid, found.id);
    expect((await lf.scanProjectFolder(pid)).added).toBe(0);
    expect(fs.files.has(`${FOLDER}/Found.fountain`)).toBe(true);
  });
  it("moves files to a new folder, removing each old one only once the new one is written", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("words"));
    const result = await lf.moveProjectFolder(pid, "/nas/MyFilm");
    expect(result).toEqual({ moved: 1, failed: [] });
    expect(fs.files.has(`${FOLDER}/Pilot.odraft`)).toBe(false);
    expect(fs.files.get("/nas/MyFilm/Pilot.odraft")?.text).toContain("words");
    expect((await lf.getLink(id))?.path).toBe("/nas/MyFilm/Pilot.odraft");
    expect(lib.projects.get(pid)?.properties.folder_path).toBe("/nas/MyFilm");
  });
  it("leaves the files on disk when the project goes back to the library", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("words"));
    await lf.detachProjectFolder(pid);
    expect(await lf.getLink(id)).toBeNull();
    expect(fs.files.has(`${FOLDER}/Pilot.odraft`)).toBe(true);
    expect(lib.projects.get(pid)?.properties.folder_path).toBe("");
  });
});
describe("a file changed outside OpenDraft", () => {
  it("is loaded when the library has nothing the file lacks \u2014 keeping the notes .fountain cannot hold", async () => {
    const pid = await folderProject("fountain");
    const id = await newScript(pid, "Pilot", doc("original", { _notes: [{ id: "n1", text: "keep me" }] }));
    touch(`${FOLDER}/Pilot.fountain`, "INT. ROOM - DAY\n\nRewritten on the laptop.\n");
    const result = await lf.syncScriptWithFile(pid, id);
    expect(result.kind).toBe("loaded-from-file");
    const content = lib.scripts.get(id).content;
    expect(JSON.stringify(content.content)).toContain("Rewritten on the laptop");
    expect(content._notes).toEqual([{ id: "n1", text: "keep me" }]);
  });
  it("is never overwritten by a save \u2014 the save stops and the question is raised", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("mine"));
    touch(`${FOLDER}/Pilot.odraft`, fs.files.get(`${FOLDER}/Pilot.odraft`).text.replace("mine", "theirs"));
    await save(pid, id, { content: doc("mine, edited") });
    expect(fs.files.get(`${FOLDER}/Pilot.odraft`)?.text).toContain("theirs");
    expect(useLinkedFileStore.getState().byScript[id]?.state).toBe("conflict");
  });
  it("keeps the file's version as a copy when the writer keeps OpenDraft's", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("mine"));
    touch(`${FOLDER}/Pilot.odraft`, fs.files.get(`${FOLDER}/Pilot.odraft`).text.replace("mine", "theirs"));
    await save(pid, id, { content: doc("mine, edited") });
    answerNextConflict("library");
    const result = await lf.syncScriptWithFile(pid, id);
    expect(result.kind).toBe("kept-library");
    expect(fs.files.get(`${FOLDER}/Pilot.odraft`)?.text).toContain("mine, edited");
    const preserved = result.kind === "kept-library" ? result.preservedAs : null;
    expect(preserved).toMatch(/Pilot \(changed outside OpenDraft .*\)\.odraft$/);
    expect(fs.files.get(preserved)?.text).toContain("theirs");
  });
  it("writes what is on screen, not just the last save, when the writer keeps OpenDraft's", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("saved draft"));
    touch(`${FOLDER}/Pilot.odraft`, fs.files.get(`${FOLDER}/Pilot.odraft`).text.replace("saved draft", "theirs"));
    const onScreen = doc("typed but not saved");
    answerNextConflict("library");
    const result = await lf.syncScriptWithFile(pid, id, {
      hasUnsavedEdits: true,
      saveUnsavedEdits: async () => {
        await fakeApi.saveScript(pid, id, { content: onScreen });
      }
    });
    expect(result.kind === "kept-library" && result.unsavedStored).toBe(true);
    expect(fs.files.get(`${FOLDER}/Pilot.odraft`)?.text).toContain("typed but not saved");
  });
  it("records OpenDraft's version in Version History when the writer takes the file's", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("mine"));
    touch(`${FOLDER}/Pilot.odraft`, fs.files.get(`${FOLDER}/Pilot.odraft`).text.replace("mine", "theirs"));
    answerNextConflict("file");
    const unsaved = mock.fn(async () => {
    });
    const result = await lf.syncScriptWithFile(pid, id, { hasUnsavedEdits: true, saveUnsavedEdits: unsaved });
    expect(result.kind).toBe("loaded-from-file");
    expect(unsaved.mock.callCount()).toBe(1);
    expect(lib.checkins).toHaveLength(1);
    expect(JSON.stringify(lib.scripts.get(id).content)).toContain("theirs");
  });
});
describe("a drive that goes away", () => {
  it("costs the save nothing: the file is marked pending and written when the drive returns", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("v1"));
    fs.offline.add("/raid");
    await save(pid, id, { content: doc("written while offline") });
    expect(lib.scripts.get(id).content).toEqual(doc("written while offline"));
    expect((await lf.getLink(id))?.pending).toBe(true);
    expect(useLinkedFileStore.getState().byScript[id]?.state).toBe("pending");
    expect(await lf.retryPendingWrites()).toBe(1);
    fs.offline.clear();
    expect(await lf.retryPendingWrites()).toBe(0);
    expect(fs.files.get(`${FOLDER}/Pilot.odraft`)?.text).toContain("written while offline");
    expect((await lf.getLink(id))?.pending).toBe(false);
  });
  it("opens the library copy and says so when the file cannot be reached", async () => {
    const pid = await folderProject();
    const id = await newScript(pid, "Pilot", doc("v1"));
    fs.offline.add("/raid");
    const result = await lf.syncScriptWithFile(pid, id);
    expect(result.kind).toBe("unreachable");
  });
});
describe("a single script saved to a file", () => {
  it("links to the chosen file, writes it, and keeps the file when unlinked", async () => {
    const p = await fakeApi.createProject("Library project");
    const created = await fakeApi.createScript(p.id, { title: "Short", content: doc("tiny") });
    const outcome = await lf.linkScriptToFile(p.id, created.meta.id, "/raid/Short.fdx");
    expect(outcome).toBe("written");
    expect(fs.files.get("/raid/Short.fdx")?.text).toContain("<FinalDraft");
    expect((await lf.findLinkByPath("/RAID/short.FDX"))?.scriptId).toBe(created.meta.id);
    await lf.unlinkScript(created.meta.id);
    expect(await lf.getLink(created.meta.id)).toBeNull();
    expect(fs.files.has("/raid/Short.fdx")).toBe(true);
  });
  it("refuses a format it cannot keep a script in", async () => {
    const p = await fakeApi.createProject("Library project");
    const created = await fakeApi.createScript(p.id, { title: "Short", content: doc("tiny") });
    await expect(lf.linkScriptToFile(p.id, created.meta.id, "/raid/Short.docx")).rejects.toThrow(/\.odraft/);
  });
});
describe("merging what a file format cannot carry", () => {
  it("takes app state the file lacks from the library, and nothing the file has", () => {
    const merged = lf.mergeKeptMetadata(
      { type: "doc", content: [], _revisionMode: true },
      { type: "doc", content: [{ type: "action" }], _notes: ["n"], _revisionMode: false, other: "x" }
    );
    expect(merged).toEqual({ type: "doc", content: [], _revisionMode: true, _notes: ["n"] });
  });
});
describe("naming a project opened from a folder", () => {
  it('takes the film name over a generic folder like "scripts"', () => {
    expect(lf.projectNameForFolder("/Volumes/RAID/MyFilm/scripts")).toBe("MyFilm");
    expect(lf.projectNameForFolder("D:\\Work\\Night Shift\\Drafts\\")).toBe("Night Shift");
    expect(lf.projectNameForFolder("/Volumes/RAID/MyFilm")).toBe("MyFilm");
    expect(lf.projectNameForFolder("D:\\scripts")).toBe("scripts");
  });
});
