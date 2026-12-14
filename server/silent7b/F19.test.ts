/**
 * F19: while a broadcast waits for Meta's approval, the check could fail (.catch(() => null), no log)
 * and it could wait forever: the owner was told "will go once approved" and heard nothing more. Now a
 * failed check is recorded, and a broadcast still waiting after three days is told to the owner once,
 * with what they can do (wait or cancel). Nothing is sent before approval.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async (_w: string, t: string) => (told.push(t), true)) }));

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("./errands.setup");
const b = await import("../modules/broadcast");
const { listActions } = await import("../actionResults");

let down = true;
const sends: string[] = [];
b.setBroadcastFetch((async (url: string) => {
  if (String(url).includes("/Messages")) sends.push(url);
  if (down) throw new TypeError("fetch failed");
  return new Response(JSON.stringify({ whatsapp: { status: "received" } }), { status: 200 });
}) as never);

beforeEach(() => {
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  told.length = 0;
  sends.length = 0;
  db().prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('he1','broadcast','active',0,9e15,0), ('it1','broadcast','active',0,9e15,0)").run();
});

const pending = (ws: string, createdAt: number) =>
  db().prepare("INSERT INTO broadcasts (id, workspace_id, body, status, content_sid, reason, total, sent, checked_at, created_at) VALUES (?,?, 'promo', 'pending', 'HX1', '', 3, 0, 0, ?)").run(`b-${ws}`, ws, createdAt);

describe("F19 a broadcast waiting for approval", () => {
  it("a failed approval check is recorded, not swallowed (it)", async () => {
    const t0 = Date.now();
    pending("it1", t0);
    await b.dueBroadcasts(t0 + 3600e3);
    expect(listActions("it1").find((r) => r.kind === "broadcast.approval")).toMatchObject({ status: "FAILED" });
    expect(sends.length).toBe(0);
  });

  it("still waiting after three days: the owner is told once (he)", async () => {
    down = false;
    const t0 = Date.now();
    pending("he1", t0);
    await b.dueBroadcasts(t0 + 3.2 * 864e5);
    await b.dueBroadcasts(t0 + 3.5 * 864e5);
    expect(told.length).toBe(1);
    expect(told[0]).toMatch(/אישור/);
    expect(sends.length).toBe(0);
  });
});
