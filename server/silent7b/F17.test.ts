/**
 * F17: handoff to a person. The conversation went to human mode (the AI stops answering) and the
 * customer was told "a person will continue here soon", even when no e-mail and no WhatsApp reached
 * the owner. Now: the open request is recorded (needs a person), the agent is told nobody was reached
 * and words it honestly (no promise of a callback), the notice is retried later, and the owner is
 * alerted in the app. When the owner was reached, nothing changes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const reach = vi.hoisted(() => ({ wa: false, mail: false }));
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => reach.wa) }));
vi.mock("../mailer", async (orig) => ({ ...((await orig()) as object), mailConfigured: () => true, sendMail: vi.fn(async () => reach.mail) }));

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { handoffTool, retryHandoffNotices } = await import("../modules/handoff");
const { listActions } = await import("../actionResults");

const conv = (ws: string) => {
  db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES (?, ?, 'widget', 'v1', 0, 0)").run(`c-${ws}`, ws);
  return `c-${ws}`;
};

beforeEach(() => {
  freshDb();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','o@x.co','o','h',0)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

describe("F17 handoff when nobody could be told", () => {
  it("the agent is told nobody was reached; the request is open and needs a person (he)", async () => {
    Object.assign(reach, { wa: false, mail: false });
    const c = conv("he1");
    const out = await (handoffTool("he1", c, "נועה") as unknown as { run: (x: object) => Promise<string> }).run({ reason: "רוצה החזר", summary: "דנה, 050..." });
    expect(out).not.toMatch(/will continue here soon/);
    expect(out).toMatch(/could not reach/i);
    expect(out).toMatch(/do not promise/i);
    const a = listActions("he1").find((r) => r.kind === "handoff.notify")!;
    expect(a).toMatchObject({ status: "FAILED", needsHuman: true, proof: { conversation: c } });
    // Retried later: when it then gets through, the record says so.
    reach.wa = true;
    expect(await retryHandoffNotices()).toBe(0); // not at once: ten minutes later
    expect(await retryHandoffNotices(Date.now() + 11 * 60e3)).toBe(1);
    expect(listActions("he1").find((r) => r.kind === "handoff.notify")!.status).toBe("SUCCESS");
    expect(await retryHandoffNotices(Date.now() + 30 * 60e3)).toBe(0); // and never twice
  });

  it("owner reached: the usual words, recorded as delivered to a channel (it)", async () => {
    Object.assign(reach, { wa: true, mail: false });
    const out = await (handoffTool("it1", conv("it1"), "Giulia") as unknown as { run: (x: object) => Promise<string> }).run({ reason: "reclamo", summary: "Anna" });
    expect(out).toMatch(/will continue here soon/);
    expect(listActions("it1").find((r) => r.kind === "handoff.notify")).toMatchObject({ status: "SUCCESS" });
  });
});
