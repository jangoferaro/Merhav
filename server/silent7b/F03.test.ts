/**
 * F03: during a call Nirit asks the owner on WhatsApp. Before 7B ask_owner said "Sent" even when the
 * WhatsApp could not go out, so she kept the other side on hold for a minute for nothing. Now she is
 * told the owner could not be reached and not to wait, and the action is recorded as FAILED.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const reach = vi.hoisted(() => ({ ok: false, told: [] as string[] }));
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (_ws: string, text: string) => (reach.told.push(text), reach.ok)),
  ownerPhones: () => [],
}));

const { db } = await import("../db");
const { freshDb, errand } = await import("./errands.setup");
const e = await import("../modules/errands");
const { listActions } = await import("../actionResults");
type Tool = { name: string; run: (x: object) => Promise<string> };
const ask = (ws: string) => {
  const row = db().prepare("SELECT * FROM errands WHERE id = ?").get(errand(ws)) as never;
  return (e.callTools(row, {}, {}) as unknown as Tool[]).find((t) => t.name === "ask_owner")!;
};

beforeEach(() => {
  freshDb();
  reach.told.length = 0;
});

describe("F03 ask_owner when the owner cannot be reached", () => {
  it("does not say sent, tells her not to wait (he)", async () => {
    reach.ok = false;
    const out = await ask("he1").run({ question: "חמישי מלא; שישי 10:00?" });
    expect(out).not.toMatch(/^Sent to the owner/);
    expect(out).toMatch(/could not reach the owner/i);
    expect(out).toMatch(/do not wait|don't wait/i);
    expect(listActions("he1").find((r) => r.kind === "errand.ask_owner")).toMatchObject({ status: "FAILED", failure: "not_connected" });
  });

  it("when it really went out, it says so and records success with proof (it)", async () => {
    reach.ok = true;
    const out = await ask("it1").run({ question: "Giovedì pieno; venerdì alle 10?" });
    expect(out).toMatch(/^Sent to the owner/);
    expect(listActions("it1").find((r) => r.kind === "errand.ask_owner")).toMatchObject({ status: "SUCCESS", delivery: "accepted" });
  });
});
