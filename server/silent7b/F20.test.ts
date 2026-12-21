/**
 * F20: Google reviews. A failed fetch was swallowed (catch { continue }) after the poll time was
 * already written, so when the very first look failed, the next one was not "first" and every old
 * review got a drafted reply and a WhatsApp to the owner. A failed draft or owner notice vanished too.
 * Now the first look counts only once it worked, and each failure is recorded.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
const g = vi.hoisted(() => ({ down: true, draftFails: false }));
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async (_w: string, t: string) => (told.push(t), true)) }));
vi.mock("../modules/addons", async (orig) => ({ ...((await orig()) as object), hasAddon: () => true }));
vi.mock("../modules/gbp", async (orig) => ({
  ...((await orig()) as object),
  gbpConnected: () => true,
  gbpReviews: async () => {
    if (g.down) throw new Error("gbp 503");
    return [
      { id: "r1", author: "Anna", stars: 5, comment: "ottimo", reply: "" },
      { id: "r2", author: "Luca", stars: 4, comment: "bene", reply: "" },
    ];
  },
  draftReviewReply: async () => {
    if (g.draftFails) throw new Error("model overloaded");
    return "Grazie!";
  },
}));

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { dueReviewReplies } = await import("../modules/reviews");
const { listActions } = await import("../actionResults");

beforeEach(() => {
  freshDb();
  told.length = 0;
  Object.assign(g, { down: true, draftFails: false });
  db().prepare("INSERT INTO gbp_location (workspace_id, account, location, title, updated_at) VALUES ('it1','a/1','locations/1','Salone',0), ('he1','a/2','locations/2','מספרה',0)").run();
});

describe("F20 Google reviews", () => {
  it("a failed first look does not flood the owner with old reviews later (it)", async () => {
    const t0 = Date.now();
    await dueReviewReplies(t0);
    g.down = false;
    await dueReviewReplies(t0 + 4 * 3600e3);
    expect(told.length).toBe(0);
    expect(listActions("it1").find((r) => r.kind === "reviews.poll")).toMatchObject({ status: "FAILED" });
    expect((db().prepare("SELECT count(*) AS n FROM review_drafts WHERE workspace_id = 'it1' AND status = 'drafted'").get() as { n: number }).n).toBe(0);
  });

  it("a reply that could not be drafted is recorded (he)", async () => {
    g.down = false;
    const t0 = Date.now();
    await dueReviewReplies(t0); // first look: records what is there
    db().prepare("DELETE FROM review_drafts WHERE workspace_id = 'he1' AND review_id = 'r2'").run(); // r2 is new now
    g.draftFails = true;
    await dueReviewReplies(t0 + 4 * 3600e3);
    expect(listActions("he1").find((r) => r.kind === "reviews.draft")).toMatchObject({ status: "FAILED" });
  });
});
