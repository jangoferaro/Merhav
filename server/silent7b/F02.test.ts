/**
 * F02: a queued call that is cancelled before dialling (add-on off, allowance used, number asked not
 * to be called) used to turn 'off' silently, after the owner was told "she is calling". Now the owner
 * hears why, and the action is recorded as BLOCKED with the reason.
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
const { listActions } = await import("../actionResults");
const placed: unknown[] = [];
e.setErrandTwilio((async (_p: string, init: unknown) => (placed.push(init), { sid: "CA1" })) as never);

const tue11 = Date.UTC(2026, 11, 8, 9, 0);
beforeEach(() => {
  freshDb();
  told.length = 0;
  placed.length = 0;
});

describe("F02 queued errand cancelled before dialling", () => {
  it("number on the do-not-call list: no call, the owner is told why (he)", async () => {
    e.addDoNotCall("+972521234567", null);
    const id = errand("he1", { status: "queued", attempts: 0, answered: 0 });
    await e.dueErrands(tue11);
    expect(placed.length).toBe(0);
    expect((db().prepare("SELECT status FROM errands WHERE id = ?").get(id) as { status: string }).status).toBe("off");
    expect(told.at(-1) ?? "").toContain("ביקש שלא יתקשרו");
    expect(listActions("he1").find((r) => r.kind === "errand.call")).toMatchObject({ status: "BLOCKED", failure: "permanent" });
  });

  it("assistant add-on not ready: no call, the owner is told (it)", async () => {
    delete process.env.ELEVENLABS_API_KEY;
    errand("it1", { status: "queued", attempts: 0, answered: 0 });
    await e.dueErrands(tue11);
    process.env.ELEVENLABS_API_KEY = "el";
    expect(placed.length).toBe(0);
    expect(told.at(-1) ?? "").toContain("non è partita");
    expect(listActions("it1").find((r) => r.kind === "errand.call")).toMatchObject({ status: "BLOCKED", failure: "not_connected", needsHuman: true });
  });
});
