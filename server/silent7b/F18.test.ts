/**
 * F18: a customer broadcast. Sends that failed were stored with an empty id, never retried, dropped
 * from "remaining", and the owner was told "sent to N people" with N = successes only, no word on
 * failures (all failed: "sent to 0 people"). Now: a send the provider refused is retried once; a send
 * whose outcome is unknown (network cut) is never retried blindly (it may have gone out); the owner
 * is told how many got it, how many did not, and why; the action is recorded with done/total.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async (_w: string, t: string) => (told.push(t), true)) }));

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("./errands.setup");
const b = await import("../modules/broadcast");
const { listActions } = await import("../actionResults");

/** Per phone: how its sends go, in order ('ok', 'refused', 'cut'). */
let plan: Record<string, string[]> = {};
const attempts: string[] = [];
b.setBroadcastFetch((async (_url: string, init: { body?: unknown }) => {
  const to = new URLSearchParams(String(init.body)).get("To")!.replace("whatsapp:", "");
  attempts.push(to);
  const how = plan[to]?.shift() ?? "ok";
  if (how === "cut") throw new TypeError("fetch failed");
  if (how === "refused") return new Response(JSON.stringify({ message: "Template not approved for this number" }), { status: 400 });
  return new Response(JSON.stringify({ sid: `SM${attempts.length}` }), { status: 201 });
}) as never);

function broadcast(ws: string, phones: string[]) {
  for (const p of phones) db().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, source, consent_at) VALUES (?,?, 'test', 1)").run(ws, p);
  db().prepare("INSERT INTO broadcasts (id, workspace_id, body, status, content_sid, reason, total, sent, checked_at, created_at) VALUES (?,?, 'מבצע', 'sending', 'HX1', '', ?, 0, 0, 0)").run(`b-${ws}`, ws, phones.length);
}

beforeEach(() => {
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  told.length = 0;
  attempts.length = 0;
  plan = {};
  db().prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('he1','broadcast','active',0,9e15,0), ('it1','broadcast','active',0,9e15,0)").run();
});

describe("F18 broadcast failures", () => {
  it("a refused send is retried once, an unknown one never; the owner hears the real numbers (he)", async () => {
    plan = { "+972520000002": ["refused", "ok"], "+972520000003": ["cut"] };
    broadcast("he1", ["+972520000001", "+972520000002", "+972520000003"]);
    const t0 = Date.now();
    await b.dueBroadcasts(t0);
    await b.dueBroadcasts(t0 + 5 * 60e3);
    await b.dueBroadcasts(t0 + 10 * 60e3);
    expect(attempts.filter((p) => p === "+972520000002").length).toBe(2);
    expect(attempts.filter((p) => p === "+972520000003").length).toBe(1); // never blind
    const last = told.at(-1)!;
    expect(last).toContain("2");
    expect(last).toMatch(/לא/);
    expect(last).not.toBe("הודעת התפוצה נשלחה ל-2 אנשים.");
    expect(listActions("he1").find((r) => r.kind === "broadcast")).toMatchObject({ status: "PARTIAL_SUCCESS", done: 2, total: 3 });
  });

  it("all refused: not 'sent to 0 people', a failure with the reason (it)", async () => {
    plan = { "+393330000001": ["refused", "refused"] };
    broadcast("it1", ["+393330000001"]);
    const t0 = Date.now();
    await b.dueBroadcasts(t0);
    await b.dueBroadcasts(t0 + 5 * 60e3);
    expect(told.at(-1)!).not.toMatch(/inviato a 0/);
    expect(told.at(-1)!).toContain("Template not approved");
    expect(listActions("it1").find((r) => r.kind === "broadcast")).toMatchObject({ status: "FAILED", done: 0, total: 1 });
  });
});
