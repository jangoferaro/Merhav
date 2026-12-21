/**
 * F23 (all owner notices): every scheduler notice (domain live, lead callback, twin ready, broadcast
 * result, own number, meters...) goes through notifyOwner, whose "false" was ignored by most callers.
 * Now a notice that reached no one is recorded once (no message text is stored), so it shows among the
 * owner's open items instead of vanishing.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { freshDb } = await import("./errands.setup");
const { notifyOwner } = await import("../modules/ownerline");
const { listActions } = await import("../actionResults");

beforeEach(() => freshDb());

describe("F23 an owner notice that reached no one", () => {
  it("is recorded once, without the message text (he, it)", async () => {
    for (const ws of ["he1", "it1"]) {
      expect(await notifyOwner(ws, "הליד דנה 0501234567 ביקש שיחזרו אליו")).toBe(false);
      await notifyOwner(ws, "הליד דנה 0501234567 ביקש שיחזרו אליו");
      const r = listActions(ws).filter((x) => x.kind === "owner.notice");
      expect(r).toMatchObject([{ status: "FAILED", failure: "not_connected", needsHuman: true }]);
      expect(JSON.stringify(r)).not.toContain("0501234567");
    }
  });
  it("a caller that records its own failure is not recorded twice", async () => {
    await notifyOwner("he1", "x", { recorded: true });
    expect(listActions("he1").filter((x) => x.kind === "owner.notice")).toEqual([]);
  });
});
