/**
 * 7D.12 flow 4: a complaint goes to a person. The customer asks for a representative; the owner notice
 * fails, then recovers; the same case is followed until a (mock) representative answers it. No early
 * "delivered", no duplicate record or notice, no other customer's details. Real handoff code; the owner
 * line (WhatsApp) is mocked; e-mail is off. What the model tells the customer is not tested (needs a real model).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evidence } from "./evidence";

const reach = vi.hoisted(() => ({ wa: false, notes: [] as { ws: string; text: string }[] }));
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (ws: string, text: string) => {
    if (!reach.wa) return false;
    reach.notes.push({ ws, text });
    return true;
  }),
}));

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { handoffTool, retryHandoffNotices, teamReply, listInbox, inboxThread } = await import("../modules/handoff");
const { listActions } = await import("../actionResults");
const { appendMessages } = await import("../modules/agents");

type Tool = { run: (x: object) => Promise<string> };
const conv = (ws: string, id: string, ext: string) => {
  db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at) VALUES (?, ?, 'agent', 'widget', ?, 0, 0)").run(id, ws, ext);
  return id;
};
const notices = (ws: string) => listActions(ws).filter((a) => a.kind === "handoff.notify");

beforeEach(() => {
  freshDb();
  reach.wa = false;
  reach.notes.length = 0;
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','o@x.co','o','h',0)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

describe.each(["he1", "it1"] as const)("flow 4 complaint to a person (%s)", (ws) => {
  const T0 = Date.now();

  it("4a notice fails, the tool says so; asked again in the same case: one record, one pending notice", async () => {
    const c = conv(ws, `c1-${ws}`, "visitor-1");
    appendMessages(c, [{ role: "user", content: ws === "he1" ? "אני רוצה לדבר עם נציג, חויבתי פעמיים" : "Voglio parlare con una persona, mi avete addebitato due volte" }]);
    const tool = handoffTool(ws, c, "Demo") as unknown as Tool;
    const out1 = await tool.run({ reason: "double charge", summary: "Demo Customer 1 asks for a person about a double charge" });
    expect(out1).toMatch(/could not reach/i);
    expect(out1).not.toMatch(/will continue here soon/);
    // The customer writes again / the model calls the tool a second time in the same case.
    const out2 = await tool.run({ reason: "double charge", summary: "Demo Customer 1 asks again" });
    const n = notices(ws);
    evidence(`f4-${ws}-4a-notice-failed`, { toolResults: [out1, out2], actions: n, inbox: listInbox(ws, "human") });
    expect(n, "one handoff record per open case, not one per call").toHaveLength(1);
    expect(n[0]).toMatchObject({ status: "FAILED", needsHuman: true, delivery: "none" });
    expect(listInbox(ws, "human")).toHaveLength(1);
  });

  it("4b the line recovers: retried once, recorded as accepted by the provider (not 'delivered'), never twice", async () => {
    const c = conv(ws, `c1-${ws}`, "visitor-1");
    await (handoffTool(ws, c, "Demo") as unknown as Tool).run({ reason: "complaint", summary: "Demo Customer 1" });
    reach.wa = true;
    expect(await retryHandoffNotices(T0 + 11 * 60e3)).toBe(1);
    expect(await retryHandoffNotices(T0 + 30 * 60e3)).toBe(0);
    const n = notices(ws);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ status: "SUCCESS", delivery: "accepted", needsHuman: false });
    expect(reach.notes).toHaveLength(1);
    expect(reach.notes[0].text).toContain(`/inbox/${c}`);
  });

  it("4c a representative answers before the retry: the case is taken, no late notice, the record says who took it", async () => {
    const c = conv(ws, `c1-${ws}`, "visitor-1");
    await (handoffTool(ws, c, "Demo") as unknown as Tool).run({ reason: "complaint", summary: "Demo Customer 1" });
    // The (mock) representative opens the inbox and answers the customer.
    const r = await teamReply(ws, c, ws === "he1" ? "שלום, כאן דנה מהצוות. אני בודקת את החיוב." : "Buongiorno, sono Dana del team. Controllo l'addebito.", "Demo Rep");
    expect(r.delivered).toBe("stored");
    reach.wa = true;
    const retried = await retryHandoffNotices(T0 + 11 * 60e3);
    const n = notices(ws);
    evidence(`f4-${ws}-4c-taken`, { teamReply: r, retried, actions: n, ownerNotes: reach.notes, thread: inboxThread(c) });
    expect(retried, "the owner is not told about a case a person already took").toBe(0);
    expect(reach.notes).toEqual([]);
    expect(n).toHaveLength(1);
    expect(n[0].needsHuman, "the case no longer shows as waiting for a person").toBe(false);
    expect(n[0].status).not.toBe("SUCCESS"); // the notice itself never got through: not reported as sent
  });

  it("4d two customers at once: each notice carries only its own case; one thread never shows the other", async () => {
    reach.wa = true;
    const c1 = conv(ws, `c1-${ws}`, "visitor-1");
    const c2 = conv(ws, `c2-${ws}`, "visitor-2");
    appendMessages(c1, [{ role: "user", content: "Customer One, phone +972520000001" }]);
    appendMessages(c2, [{ role: "user", content: "Customer Two, phone +972520000002" }]);
    await (handoffTool(ws, c1, "Demo") as unknown as Tool).run({ reason: "complaint", summary: "Customer One" });
    await (handoffTool(ws, c2, "Demo") as unknown as Tool).run({ reason: "refund", summary: "Customer Two" });
    expect(reach.notes).toHaveLength(2);
    expect(reach.notes[0].text).toContain(`/inbox/${c1}`);
    expect(reach.notes[0].text).not.toContain(c2);
    expect(JSON.stringify(inboxThread(c1))).not.toContain("Customer Two");
    // Nothing reaches the other business.
    expect(notices(ws === "he1" ? "it1" : "he1")).toEqual([]);
    // Action records carry ids only, never the customers' numbers.
    expect(JSON.stringify(notices(ws))).not.toMatch(/\+9725200000/);
  });
});

describe("flow 4, other data: WhatsApp case closed by the team, then a new case later in the same conversation", () => {
  it("closing settles the open notice; a later handoff after the AI resumed is a new case with its own notice (he, it)", async () => {
    const { setMode } = await import("../modules/handoff");
    for (const ws of ["he1", "it1"] as const) {
      db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at) VALUES (?, ?, 'agent', 'whatsapp', 'whatsapp:+972520000077', 0, 0)").run(`wa-${ws}`, ws);
      reach.wa = false;
      await (handoffTool(ws, `wa-${ws}`, "Demo") as unknown as Tool).run({ reason: "refund", summary: "Demo Customer 7" });
      setMode(ws, `wa-${ws}`, "closed");
      await new Promise((r) => setTimeout(r, 10));
      reach.wa = true;
      expect(await retryHandoffNotices(Date.now() + 11 * 60e3)).toBe(0);
      expect(notices(ws)).toMatchObject([{ status: "FAILED", needsHuman: false }]);
      // Back to the AI, and days later the customer asks for a person again: a new case.
      setMode(ws, `wa-${ws}`, "ai");
      await new Promise((r) => setTimeout(r, 5));
      const out = await (handoffTool(ws, `wa-${ws}`, "Demo") as unknown as Tool).run({ reason: "new question", summary: "Demo Customer 7 again" });
      expect(out).toMatch(/will continue here soon/);
      expect(notices(ws)).toHaveLength(2);
      expect(notices(ws)[0]).toMatchObject({ status: "SUCCESS", delivery: "accepted" });
    }
    expect(reach.notes).toHaveLength(2);
  });
});
