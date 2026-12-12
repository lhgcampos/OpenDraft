import { describe, it } from "node:test";
import { expect } from "expect";
import {
  ExternalSaveCancelled,
  guardedExternalSave,
  reviewExternalSave,
  useExternalSaveReview
} from "./externalSave.js";
describe("external source overwrite review", () => {
  for (const choice of ["cancel", "copy", "overwrite"])
    it(`handles ${choice} without writing before consent`, async (t) => {
      const original = new Uint8Array([0, 255, 2, 100]);
      let disk = original.slice();
      const write = t.mock.fn(async () => {
        disk = new Uint8Array([5]);
      });
      const saveCopy = t.mock.fn(async () => true);
      const review = t.mock.fn(async () => {
        expect(disk).toEqual(original);
        expect(write.mock.callCount()).toBe(0);
        return choice;
      });
      const promise = guardedExternalSave({
        name: "script.fadein",
        contents: new Uint8Array([5]),
        validate: async () => {
        },
        review,
        saveCopy,
        write
      });
      if (choice === "overwrite") {
        await promise;
        expect(write.mock.callCount()).toBe(1);
      } else {
        await expect(promise).rejects.toBeInstanceOf(ExternalSaveCancelled);
        expect(disk).toEqual(original);
      }
      expect(saveCopy.mock.callCount()).toBe(choice === "copy" ? 1 : 0);
    });
  it("never requests consent or writes after output validation fails", async (t) => {
    const review = t.mock.fn(), write = t.mock.fn(), saveCopy = t.mock.fn();
    await expect(
      guardedExternalSave({
        name: "script.osf",
        contents: "broken",
        validate: async () => {
          throw Error("Invalid XML");
        },
        review,
        write,
        saveCopy
      })
    ).rejects.toThrow("Invalid XML");
    expect(review.mock.callCount()).toBe(0);
    expect(write.mock.callCount()).toBe(0);
  });
  it("keeps repeated reviews distinct and resolves them in order", async () => {
    const a = reviewExternalSave("same.fdx", ["Unsupported property"]);
    const b = reviewExternalSave("same.fdx");
    const queue = useExternalSaveReview.getState().queue;
    expect(queue[0].id).not.toBe(queue[1].id);
    useExternalSaveReview.getState().answer("cancel");
    await expect(a).resolves.toBe("cancel");
    useExternalSaveReview.getState().answer("copy");
    await expect(b).resolves.toBe("copy");
  });
});
