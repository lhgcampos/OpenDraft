import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { expect } from "expect";
import FakeTimers from "@sinonjs/fake-timers";
import { ApiError } from "./api.js";
import { outdatedMergeCopies } from "../utils/scriptMerge.js";
const state = { collabAuth: { accessToken: "token", user: { id: "writer" } }, autoMergeEdits: true };
const mocks = { state, subscribe: mock.fn(), persist: mock.fn(async () => true) };
mock.module("../config.js", { namedExports: { getApiBase: () => "https://cloud.example.invalid" } });
mock.module("../stores/settingsStore.js", { namedExports: {
  useSettingsStore: { getState: () => mocks.state, subscribe: mocks.subscribe }
} });
mock.module("../i18n/index.js", { namedExports: { t: (key2) => key2 } });
mock.module("../components/Toast.jsx", { namedExports: { showToast: (...args) => mocks.toast(...args) } });
mock.module("./platform.js", { namedExports: { isNativeApp: () => true } });
mock.module("./cloudApi.js", { namedExports: {
  cloudApi: {
    getScript: (...args) => mocks.getScript(...args),
    uploadOfflineScript: (...args) => mocks.upload(...args),
    deleteScript: (...args) => mocks.deleteScript(...args),
    deleteProject: (...args) => mocks.deleteProject(...args),
    createScript: (...args) => mocks.createScript(...args)
  }
} });
mock.module("./openDocuments.js", { namedExports: {
  scriptOpenAnywhere: (...args) => mocks.openAnywhere(...args),
  scriptShowingNow: (...args) => mocks.showingNow(...args)
} });
mock.module("./offlineCloudStore.js", { namedExports: {
  readOfflineScript: (...args) => mocks.read(...args),
  editOfflineScript: (...args) => mocks.edit(...args),
  pendingOfflineScripts: (...args) => mocks.pending(...args),
  unresolvedOfflineScripts: (...args) => mocks.unresolved(...args),
  clearSyncedOfflineData: (...args) => mocks.clear(...args),
  removeOfflineScripts: (...args) => mocks.remove(...args),
  cacheOfflineCatalog: async () => {
  },
  readOfflineCatalog: async () => void 0
} });
const { offlineCloud, offlineCloudStatus, readOfflineCloudMerge, resolveOfflineCloudConflict, startOfflineCloudSync } = await import("./offlineCloud.js");
function responses(method, ...steps) {
  const next = method.mock.callCount();
  steps.forEach((reply, index) => method.mock.mockImplementationOnce(reply, next + index));
}
const navigatorProperty = Object.getOwnPropertyDescriptor(globalThis, "navigator");
let clock;
const scope = JSON.stringify(["https://cloud.example.invalid", "writer"]);
const projectId = "project";
const scriptId = "script";
const key = [scope, projectId, scriptId];
const body = (text) => ({
  type: "doc",
  content: [{ type: "action", content: [{ type: "text", text }] }]
});
const response = (text, revision) => ({
  meta: {
    id: scriptId,
    title: "Test screenplay",
    author: "",
    format: "json",
    created_at: "",
    updated_at: "",
    page_count: 0,
    size_bytes: 0,
    color: "",
    pinned: false,
    sort_order: 0,
    preview: ""
  },
  content: body(text),
  content_revision: revision
});
const rows = new Map();
const row = () => rows.get(JSON.stringify(key));
const save = (text) => offlineCloud.saveScript(projectId, scriptId, body(text));
const drain = () => clock.tickAsync(0);
const fail = (status, detail) => new ApiError(status, detail, String(status));
function changeAccount(id) {
  const previous = { ...mocks.state };
  mocks.state.collabAuth = id ? { accessToken: "token", user: { id } } : { accessToken: "", user: { id: "" } };
  const listener = mocks.subscribe.mock.calls[0].arguments[0];
  listener(mocks.state, previous);
}
before(() => {
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true, storage: { persist: mocks.persist } },
    configurable: true
  });
  clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  startOfflineCloudSync();
  clock.uninstall();
});
after(() => Object.defineProperty(globalThis, "navigator", navigatorProperty));
const edit = async (key2, change) => {
  const id = JSON.stringify(key2);
  const next = change(rows.get(id));
  if (next) rows.set(id, next);
  else rows.delete(id);
  return next;
};
beforeEach(() => {
  clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  rows.clear();
  mocks.state.collabAuth = { accessToken: "token", user: { id: "writer" } };
  mocks.state.autoMergeEdits = true;
  mocks.toast = mock.fn();
  mocks.upload = mock.fn();
  mocks.getScript = mock.fn(async () => response("original", "r0"));
  mocks.createScript = mock.fn(async () => response("copy", "copy"));
  mocks.openAnywhere = mock.fn(async () => false);
  mocks.showingNow = mock.fn(() => false);
  mocks.read = mock.fn(async (key2) => rows.get(JSON.stringify(key2)));
  mocks.edit = mock.fn(edit);
  mocks.pending = mock.fn(async (scope2) => [...rows.values()].filter((row2) => row2.scope === scope2 && row2.state === "pending"));
  mocks.unresolved = mock.fn(async (scope2) => [...rows.values()].filter((row2) => row2.scope === scope2 && row2.state !== "synced").map((row2) => [row2.scope, row2.projectId, row2.scriptId]));
  mocks.clear = mock.fn(async (scope2) => {
    for (const [id, row2] of rows) if (row2.scope === scope2 && row2.state === "synced") rows.delete(id);
    return [...rows.values()].some((row2) => row2.scope === scope2);
  });
  mocks.remove = mock.fn(async (scope2, pid, sid) => {
    for (const [id, row2] of rows) {
      if (row2.scope === scope2 && row2.projectId === pid && (!sid || row2.scriptId === sid)) rows.delete(id);
    }
  });
  mocks.deleteScript = mock.fn(async () => ({ message: "deleted" }));
  mocks.deleteProject = mock.fn(async () => ({ message: "deleted" }));
});
afterEach(() => clock.uninstall());
describe("offline cloud uploads", () => {
  it("acknowledges an earlier upload without losing a newer edit", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      await save("second edit");
      return response("first edit", "r1");
    }, async () => response("second edit", "r2"));
    await save("first edit");
    expect(mocks.persist.mock.callCount()).toBe(1);
    await drain();
    expect(row()).toMatchObject({ revision: "r1", state: "pending", script: { content: body("second edit") } });
    await clock.tickAsync(1);
    expect(mocks.upload.mock.calls.map(({ arguments: [, , content, revision] }) => [content, revision])).toEqual([
      [body("first edit"), "r0"],
      [body("second edit"), "r1"]
    ]);
    expect(row()).toMatchObject({ state: "synced", revision: "r2" });
  });
  it("retries the exact in-flight body after a lost acknowledgment", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      await save("second edit");
      throw new Error("Response lost after commit");
    }, async () => response("first edit", "r1"), async () => response("second edit", "r2"));
    await save("first edit");
    await clock.tickAsync(10);
    expect(mocks.upload.mock.calls.map(({ arguments: [, , content, revision] }) => [content, revision])).toEqual([
      [body("first edit"), "r0"],
      [body("first edit"), "r0"],
      [body("second edit"), "r1"]
    ]);
    expect(row()).toMatchObject({ state: "synced", revision: "r2", inFlight: void 0 });
  });
  it("retains newer edits on 412 and can explicitly upload them against the current cloud revision", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      await save("latest device edit");
      throw fail(412);
    });
    await save("device edit");
    await clock.tickAsync(10);
    expect(row()).toMatchObject({ state: "conflict", script: { content: body("latest device edit") } });
    responses(mocks.getScript, async () => response("other device", "r1"));
    responses(mocks.upload, async () => response("latest device edit", "r2"));
    await resolveOfflineCloudConflict(projectId, scriptId, "device");
    await drain();
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("latest device edit"), "r1"]);
    expect(row()).toMatchObject({ state: "synced", revision: "r2" });
  });
  it("can replace a conflict copy from the cloud or remove one deleted remotely", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    await save("local");
    await drain();
    responses(mocks.getScript, async () => response("cloud", "r1"));
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).resolves.toBe("resolved");
    expect(row()).toMatchObject({ state: "synced", script: { content: body("cloud") } });
    responses(mocks.upload, async () => {
      throw fail(404, { detail: { code: "offline_script_missing" } });
    });
    await save("local again");
    await drain();
    expect(row()?.state).toBe("conflict");
    responses(mocks.getScript, async () => {
      throw fail(404);
    });
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).resolves.toBe("removed");
    expect(row()).toBeUndefined();
    expect(offlineCloudStatus(projectId, scriptId)).toBeNull();
  });
  it("names a deleted cloud script instead of a generic problem when the device copy is uploaded", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(404, { detail: { code: "offline_script_missing" } });
    });
    await save("local");
    await drain();
    expect(row()?.state).toBe("conflict");
    responses(mocks.getScript, async () => {
      throw fail(404);
    });
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "device")).rejects.toThrow("toolbar:status.save.cloudDeleted");
    expect(row()).toMatchObject({ state: "conflict", script: { content: body("local") } });
  });
  it("keeps an autosave that lands while a conflict is being resolved", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    await save("device edit");
    await drain();
    responses(mocks.getScript, async () => {
      await save("typed during the fetch");
      return response("other device", "r1");
    });
    responses(mocks.upload, async () => response("typed during the fetch", "r2"));
    await resolveOfflineCloudConflict(projectId, scriptId, "device", body("device edit"));
    await drain();
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("typed during the fetch"), "r1"]);
    expect(row()).toMatchObject({ state: "synced", revision: "r2" });
  });
  it("lets a rejected upload be resolved with either choice", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(422);
    });
    await save("refused");
    await drain();
    expect(row()?.state).toBe("problem");
    responses(mocks.getScript, async () => response("cloud", "r1"));
    responses(mocks.upload, async () => response("refused", "r2"));
    await resolveOfflineCloudConflict(projectId, scriptId, "device");
    await drain();
    expect(row()).toMatchObject({ state: "synced", revision: "r2" });
    responses(mocks.upload, async () => {
      throw fail(422);
    });
    await save("refused again");
    await drain();
    expect(row()?.state).toBe("problem");
    responses(mocks.getScript, async () => response("cloud again", "r3"));
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).resolves.toBe("resolved");
    expect(row()).toMatchObject({ state: "synced", script: { content: body("cloud again") } });
  });
  it("keeps the queue retryable when the upload endpoint is absent but the script exists", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(404, { detail: "Not Found" });
    });
    await save("queued");
    await drain();
    expect(mocks.getScript.mock.callCount()).toBe(2);
    expect(row()).toMatchObject({ state: "pending", inFlight: { content: body("queued") } });
  });
  it("retains unsynced rows on account change and ignores an old response after switching back", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    await offlineCloud.getScript(projectId, "download-only");
    responses(mocks.upload, async () => {
      changeAccount("another");
      changeAccount("writer");
      return response("queued", "r1");
    }, async () => response("queued", "r1"));
    await save("queued");
    await drain();
    expect(mocks.clear.mock.calls.map((call) => call.arguments)).toContainEqual([scope]);
    expect(await mocks.read([scope, projectId, "download-only"])).toBeUndefined();
    expect(mocks.toast.mock.calls.map((call) => call.arguments)).toContainEqual(["toolbar:status.save.cloudSignOutPending", "info"]);
    expect(row()).toMatchObject({ state: "pending", revision: "r0" });
    await clock.tickAsync(1);
    expect(row()).toMatchObject({ state: "synced", revision: "r1" });
  });
  it("merges non-overlapping cloud changes after a 412 and uploads the merge", async () => {
    const two = (a, b) => ({ type: "doc", content: [
      { type: "action", content: [{ type: "text", text: a }] },
      { type: "action", content: [{ type: "text", text: b }] }
    ] });
    const withContent = (content, revision) => ({ ...response("", revision), content });
    responses(mocks.getScript, async () => withContent(two("one", "two"), "r0"));
    await offlineCloud.getScript(projectId, scriptId);
    expect(row()?.base).toEqual(two("one", "two"));
    responses(mocks.upload, async () => {
      throw fail(412);
    }, async () => withContent(two("ONE", "TWO"), "r2"));
    responses(mocks.getScript, async () => withContent(two("one", "TWO"), "r1"));
    await offlineCloud.saveScript(projectId, scriptId, two("ONE", "two"));
    await clock.tickAsync(10);
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([two("ONE", "TWO"), "r1"]);
    expect(row()).toMatchObject({ state: "synced", revision: "r2", base: two("ONE", "TWO") });
  });
  it("leaves an overlapping or open script as a conflict for the writer", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    expect(row()?.state).toBe("conflict");
    rows.clear();
    await offlineCloud.getScript(projectId, scriptId);
    mocks.openAnywhere.mock.mockImplementation(async () => true);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    await save("device edit");
    await drain();
    expect(row()?.state).toBe("conflict");
  });
  it("leaves even a non-overlapping change for review when automatic merging is off", async () => {
    const two = (a, b) => ({ type: "doc", content: [
      { type: "action", content: [{ type: "text", text: a }] },
      { type: "action", content: [{ type: "text", text: b }] }
    ] });
    const withContent = (content, revision) => ({ ...response("", revision), content });
    mocks.state.autoMergeEdits = false;
    responses(mocks.getScript, async () => withContent(two("one", "two"), "r0"));
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => withContent(two("one", "TWO"), "r1"));
    await offlineCloud.saveScript(projectId, scriptId, two("ONE", "two"));
    await drain();
    expect(row()?.state).toBe("conflict");
    expect(mocks.upload.mock.callCount()).toBe(1);
  });
  it("uploads a merge built in the dialog on the current cloud revision", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await readOfflineCloudMerge(projectId, scriptId);
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    responses(mocks.upload, async () => response("merged", "r2"));
    await resolveOfflineCloudConflict(projectId, scriptId, "merged", body("merged"));
    await drain();
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("merged"), "r1"]);
    expect(mocks.createScript.mock.callCount()).toBe(0);
    expect(row()).toMatchObject({ state: "synced", revision: "r2" });
  });
  it("saves the losing side as a copy when one whole version is kept", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await resolveOfflineCloudConflict(projectId, scriptId, "cloud");
    expect(mocks.createScript.mock.calls.map((call) => call.arguments)).toContainEqual([projectId, expect.objectContaining({ title: "Test screenplay (device copy)", content: body("device edit") }), expect.anything()]);
  });
  it("removes cached rows after an explicit script or project deletion", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    await save("queued");
    await offlineCloud.deleteScript(projectId, scriptId);
    expect(row()).toBeUndefined();
    expect(mocks.remove.mock.calls.map((call) => call.arguments)).toContainEqual([scope, projectId, scriptId]);
    await offlineCloud.getScript(projectId, scriptId);
    await save("queued again");
    responses(mocks.deleteProject, async () => {
      throw fail(404);
    });
    await offlineCloud.deleteProject(projectId);
    expect(row()).toBeUndefined();
    expect(mocks.remove.mock.calls.map((call) => call.arguments)).toContainEqual([scope, projectId, void 0]);
  });
  it("opens and saves online with a revision when device storage cannot cache a download", async () => {
    mocks.edit.mock.mockImplementation(async () => {
      throw new Error("Storage full");
    });
    await expect(offlineCloud.getScript(projectId, scriptId)).resolves.toMatchObject({ content_revision: "r0" });
    responses(mocks.upload, async () => response("online edit", "r1"));
    await expect(save("online edit")).resolves.toMatchObject({ content_revision: "r1" });
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("online edit"), "r0"]);
  });
  it("duplicates the queued device content rather than the older cloud body", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    await save("queued copy");
    responses(mocks.createScript, async () => response("queued copy", "new"));
    await offlineCloud.duplicateScript(projectId, scriptId);
    expect(mocks.createScript.mock.calls.map((call) => call.arguments)).toContainEqual([projectId, {
      title: "Test screenplay (copy)",
      content: body("queued copy"),
      format: "json"
    }, expect.objectContaining({ key: scope })]);
    expect(mocks.getScript.mock.callCount()).toBe(1);
  });
  it("does not upload a merge when the cloud changed while the dialog was open, and rebuilds it", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    expect(row()?.state).toBe("conflict");
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    const opened = await readOfflineCloudMerge(projectId, scriptId);
    expect(opened.cloudRevision).toBe("r1");
    const uploads = mocks.upload.mock.calls.length;
    responses(mocks.getScript, async () => response("another device", "r2"));
    const failure = await resolveOfflineCloudConflict(projectId, scriptId, "merged", body("merged on r1"), opened.cloudRevision).catch((error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.message).toBe("toolbar:status.save.cloudChangedDuringMerge");
    expect(outdatedMergeCopies(failure)).toMatchObject({ cloud: body("another device"), cloudRevision: "r2", base: body("original") });
    await drain();
    expect(mocks.upload.mock.calls.length).toBe(uploads);
    expect(row()).toMatchObject({ state: "conflict", script: { content: body("device edit") } });
    responses(mocks.getScript, async () => response("another device", "r2"));
    responses(mocks.upload, async () => response("merged on r2", "r3"));
    await resolveOfflineCloudConflict(projectId, scriptId, "merged", body("merged on r2"), "r2");
    await drain();
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("merged on r2"), "r2"]);
    expect(row()).toMatchObject({ state: "synced", revision: "r3" });
  });
  it("also catches a cloud change when the caller does not pass the revision back", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await readOfflineCloudMerge(projectId, scriptId);
    responses(mocks.getScript, async () => response("another device", "r2"));
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "merged", body("merged"))).rejects.toThrow("toolbar:status.save.cloudChangedDuringMerge");
    responses(mocks.getScript, async () => response("another device", "r2"));
    responses(mocks.upload, async () => response("merged", "r3"));
    await resolveOfflineCloudConflict(projectId, scriptId, "merged", body("merged"));
    await drain();
    expect(mocks.upload.mock.calls.at(-1)?.arguments.slice(2, 4)).toEqual([body("merged"), "r2"]);
  });
  it("explains a full plan instead of failing when the losing version cannot be kept as a copy", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    responses(mocks.createScript, async () => {
      throw fail(402);
    });
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).rejects.toThrow("toolbar:status.save.cloudCopyQuotaDevice");
    expect(row()).toMatchObject({ state: "conflict", script: { content: body("device edit") } });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    responses(mocks.createScript, async () => {
      throw fail(402);
    });
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "device")).rejects.toThrow("toolbar:status.save.cloudCopyQuotaCloud");
    expect(row()).toMatchObject({ state: "conflict", script: { content: body("device edit") } });
  });
  it("does not save the kept copy twice when a retry follows a failed step", async () => {
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await save("device edit");
    await drain();
    responses(mocks.createScript, async () => {
      responses(mocks.edit, edit, async () => {
        throw new Error("Storage full");
      });
      return response("device edit", "copy");
    });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).rejects.toThrow("Storage full");
    expect(row()).toMatchObject({ state: "conflict", keptCopy: { choice: "cloud" } });
    responses(mocks.getScript, async () => response("cloud edit", "r1"));
    await expect(resolveOfflineCloudConflict(projectId, scriptId, "cloud")).resolves.toBe("resolved");
    expect(mocks.createScript.mock.callCount()).toBe(1);
    expect(row()).toMatchObject({ state: "synced", script: { content: body("cloud edit") } });
    expect(row()?.keptCopy).toBeUndefined();
  });
  it("leaves a background merge for the writer when the script is opened while the cloud copy is fetched", async () => {
    const two = (a, b) => ({ type: "doc", content: [
      { type: "action", content: [{ type: "text", text: a }] },
      { type: "action", content: [{ type: "text", text: b }] }
    ] });
    const withContent = (content, revision) => ({ ...response("", revision), content });
    responses(mocks.getScript, async () => withContent(two("one", "two"), "r0"));
    await offlineCloud.getScript(projectId, scriptId);
    responses(mocks.upload, async () => {
      throw fail(412);
    });
    responses(mocks.getScript, async () => {
      mocks.showingNow.mock.mockImplementation(() => true);
      return withContent(two("one", "TWO"), "r1");
    });
    await offlineCloud.saveScript(projectId, scriptId, two("ONE", "two"));
    await drain();
    expect(mocks.upload.mock.callCount()).toBe(1);
    expect(row()).toMatchObject({ state: "conflict", revision: "r0", script: { content: two("ONE", "two") } });
  });
});
