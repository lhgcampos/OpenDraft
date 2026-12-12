import { describe, it } from "node:test";
import { expect } from "expect";
import { ApiError } from "./api.js";
import { CloudUnreachable } from "./cloudApi.js";
import {
  MAX_SYNC_ATTEMPTS,
  RETRY_DELAYS_MS,
  isDue,
  isLiveRefusal,
  needsDecision,
  problemOf,
  recordFailure,
  retryIsPointless
} from "./syncAttempts.js";
describe("sync attempts", () => {
  it("names what went wrong in terms the writer can act on", () => {
    expect(problemOf(new ApiError(402, { detail: { kind: "storage" } }), "upload")).toBe("quota");
    expect(problemOf(new ApiError(402, { detail: { kind: "files" } }), "script")).toBe("fileLimit");
    expect(problemOf(new ApiError(402), "script")).toBe("fileLimit");
    expect(problemOf(new ApiError(402, { detail: { kind: "upload" } }), "upload")).toBe("tooLarge");
    expect(problemOf(new ApiError(413), "upload")).toBe("tooLarge");
    expect(problemOf(new ApiError(415), "upload")).toBe("fileType");
    expect(problemOf(new ApiError(404), "download")).toBe("missing");
    expect(problemOf(new ApiError(404), "details")).toBe("refused");
    expect(problemOf(new ApiError(503), "script")).toBe("network");
    expect(problemOf(new CloudUnreachable("cannot reach"), "script")).toBe("network");
    expect(problemOf(new Error("asset file missing"), "upload")).toBe("local");
    expect(problemOf(new SyntaxError("Unexpected token"), "script")).toBe("local");
    expect(problemOf(new TypeError("Cannot read properties of undefined (reading 'updated_at')"), "script")).toBe("local");
  });
  it("tells a screenplay edited in a live session from other refusals, and goes to the limit at once", () => {
    const live = new ApiError(409, { detail: { error: "script_is_live", message: "edited live" } });
    expect(problemOf(live, "script")).toBe("live");
    expect(isLiveRefusal(live)).toBe(true);
    expect(problemOf(new ApiError(409, { detail: "Refusing to overwrite with an empty body" }), "script")).toBe("refused");
    expect(isLiveRefusal(new ApiError(409))).toBe(false);
    expect(problemOf(new ApiError(503, { detail: { error: "sharing_unavailable" } }), "script")).toBe("network");
    const record = recordFailure(void 0, "script:a", "script", "Pilot", "live", 1e3);
    expect(record).toMatchObject({ attempts: MAX_SYNC_ATTEMPTS, next_try: 0 });
    expect(needsDecision(record)).toBe(true);
    expect(retryIsPointless("live")).toBe(true);
    expect(retryIsPointless("refused")).toBe(false);
  });
  it("waits longer after each refusal and stops at the limit", () => {
    let record;
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS; n++) {
      record = recordFailure(record, "script:a", "script", "Pilot", "refused", 1e3);
      expect(record.attempts).toBe(n);
      expect(record.next_try).toBe(n < MAX_SYNC_ATTEMPTS ? 1e3 + RETRY_DELAYS_MS[n - 1] : 0);
    }
    expect(needsDecision(record)).toBe(true);
    expect(isDue(record, Number.MAX_SAFE_INTEGER)).toBe(false);
  });
  it("keeps retrying a brief failure at the longest wait, one short of the limit", () => {
    let record;
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS + 3; n++) {
      record = recordFailure(record, "script:a", "script", "Pilot", "network", 1e3);
      expect(record.attempts).toBe(Math.min(n, MAX_SYNC_ATTEMPTS - 1));
      expect(record.next_try).toBe(1e3 + RETRY_DELAYS_MS[Math.min(n, RETRY_DELAYS_MS.length) - 1]);
    }
    expect(record.next_try).toBe(1e3 + RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
    expect(needsDecision(record)).toBe(false);
    expect(needsDecision(recordFailure(record, "script:a", "script", "Pilot", "refused", 2e3))).toBe(true);
  });
  it("sends a failure no retry can fix straight to the limit", () => {
    const record = recordFailure(void 0, "upload:a", "upload", "a.mov", "tooLarge", 0);
    expect(record.attempts).toBe(MAX_SYNC_ATTEMPTS);
    expect(needsDecision(record)).toBe(true);
  });
  it("never tries an item the writer left out, and does not ask about it", () => {
    const record = { ...recordFailure(void 0, "upload:a", "upload", "a.mov", "quota", 0), kept: 1 };
    expect(isDue(record, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(needsDecision(record)).toBe(false);
    expect(recordFailure(record, "upload:a", "upload", "a.mov", "quota", 5).kept).toBe(1);
  });
});
