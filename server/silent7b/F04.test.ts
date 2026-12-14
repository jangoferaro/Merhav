/**
 * F04: a call that could not be placed (Twilio/API/number error) was reported to the owner as "tried
 * twice, nobody answered", after one attempt. Now a technical failure is told as such, and a no-answer
 * stays a no-answer. Same for lead callbacks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (_ws: string, text: string) => (told.push(text), true)),
  ownerPhones: () => [],
}));

process.env.ELEVENLABS_API_KEY = "el";
process.env.ELEVENLABS_VOICE_ID = "v1";
process.env.ERRAND_FROM = "+97230000000";
const { db } = await import("../db");
const { freshDb, errand } = await import("./errands.setup");
const e = await import("../modules/errands");
const lc = await import("../modules/leadCallback");
const { listActions } = await import("../actionResults");
e.setErrandTwilio((async () => {
  throw new Error("Twilio 21215: geo permission");
}) as never);

const tue11 = Date.UTC(2026, 11, 8, 9, 0);
beforeEach(() => {
  freshDb();
  told.length = 0;
});

describe("F04 technical call failure is not 'no answer'", () => {
  it("errand: the call could not be placed (he)", async () => {
    errand("he1", { status: "queued", attempts: 0, answered: 0 });
    await e.dueErrands(tue11);
    expect(told.at(-1)!).not.toContain("ניסתה פעמיים");
    expect(told.at(-1)!).toContain("לא הצליחה להוציא את השיחה");
    expect(listActions("he1").find((r) => r.kind === "errand.call")).toMatchObject({ status: "FAILED", failure: "temporary" });
  });

  it("lead callback: last try failed technically (it)", async () => {
    db().prepare("INSERT INTO lead_callbacks (id, workspace_id, name, phone, status, attempts, due_at, created_at) VALUES ('l1','it1','Anna','+393331234567','calling',2,0,0)").run();
    lc.callEnded("l1", "failed", tue11);
    await new Promise((r) => setTimeout(r, 10));
    expect(told.at(-1)!).not.toContain("senza risposta");
    expect(told.at(-1)!).toContain("non è partita");
  });

  it("a real no-answer keeps its words (he)", async () => {
    const id = errand("he1", { status: "calling", attempts: 2, answered: 0 });
    await e.errandEnded(id, "no-answer", tue11);
    expect(told.at(-1)!).toContain("ניסתה פעמיים");
  });
});
