import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { expect } from "expect";
import { rememberLastSession, readLastSession, clearLastSession, forgetLastSessionFor } from "./lastSession.js";
let instance = 0;
const freshService = () => import(`./lastSession.js?instance=${++instance}`);

const KEY = "opendraft:last-session";
describe("lastSession", () => {
  beforeEach(() => {
    localStorage.clear();
    mock.method(console, "warn", () => {
    });
  });
  afterEach(() => {
    mock.restoreAll();
    delete window.openDraft;
  });
  it("round-trips the open script", () => {
    rememberLastSession("p1", "s1");
    expect(readLastSession()).toMatchObject({ projectId: "p1", scriptId: "s1" });
  });
  it("has nothing to say before anything was opened", () => {
    expect(readLastSession()).toBeNull();
  });
  it("records nothing for a document with no library identity", () => {
    rememberLastSession(null, null);
    expect(readLastSession()).toBeNull();
    rememberLastSession("p1", null);
    expect(readLastSession()).toBeNull();
  });
  it("forgets the previous script when one is closed", () => {
    rememberLastSession("p1", "s1");
    rememberLastSession(null, null);
    expect(readLastSession()).toBeNull();
  });
  it("ignores an older server session and keeps the record intact", () => {
    const record = JSON.stringify({ projectId: "p1", scriptId: "s1", at: Date.now(), owner: "legacy" });
    localStorage.setItem(KEY, record);
    expect(readLastSession()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe(record);
  });
  it("reopens an older local session with a null owner", () => {
    localStorage.setItem(KEY, JSON.stringify({ projectId: "p1", scriptId: "s1", at: Date.now(), owner: null }));
    expect(readLastSession()?.scriptId).toBe("s1");
  });
  it("is cleared on request", () => {
    rememberLastSession("p1", "s1");
    clearLastSession();
    expect(readLastSession()).toBeNull();
  });
  it("ignores a record old enough to be someone else problem", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ projectId: "p1", scriptId: "s1", at: Date.now() - 40 * 24 * 60 * 60 * 1e3 })
    );
    expect(readLastSession()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("discards an unreadable record rather than failing every launch", () => {
    localStorage.setItem(KEY, "{not json");
    expect(readLastSession()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("discards a record missing its ids", () => {
    localStorage.setItem(KEY, JSON.stringify({ projectId: "p1", at: Date.now() }));
    expect(readLastSession()).toBeNull();
  });
  it("keeps a separate record per window", async () => {
    const withLabel = async (label) => {
      window.openDraft = {
        label
      };
      return freshService();
    };
    const main = await withLabel("main");
    main.rememberLastSession("p1", "main-script");
    const second = await withLabel("main-1");
    second.rememberLastSession("p1", "second-script");
    expect((await withLabel("main")).readLastSession()?.scriptId).toBe("main-script");
    expect((await withLabel("main-1")).readLastSession()?.scriptId).toBe("second-script");
  });
});
describe("forgetLastSessionFor", () => {
  beforeEach(() => {
    localStorage.clear();
    mock.method(console, "warn", () => {
    });
  });
  afterEach(() => {
    mock.restoreAll();
  });
  it("forgets the record when its script is deleted", () => {
    rememberLastSession("p1", "s1");
    forgetLastSessionFor("p1", "s1");
    expect(readLastSession()).toBeNull();
  });
  it("forgets the record when its whole project is deleted", () => {
    rememberLastSession("p1", "s1");
    forgetLastSessionFor("p1");
    expect(readLastSession()).toBeNull();
  });
  it("keeps the record when something else is deleted", () => {
    rememberLastSession("p1", "s1");
    forgetLastSessionFor("p1", "s2");
    forgetLastSessionFor("p2");
    expect(readLastSession()).toMatchObject({ projectId: "p1", scriptId: "s1" });
  });
  it("never throws on an unreadable record", () => {
    localStorage.setItem(KEY, "{not json");
    expect(() => forgetLastSessionFor("p1", "s1")).not.toThrow();
  });
});
