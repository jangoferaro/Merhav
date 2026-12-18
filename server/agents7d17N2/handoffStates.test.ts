/**
 * 7D.17 N2: what agents are told about a hand-off separates six states, and a state with no evidence is
 * reported as unknown, never inferred (owner brief, part 1-ב: "כאשר אין ראיה למצב מסוים, אסור להסיק שהוא התרחש").
 *   פנייה נשמרה (request_saved) · התראה נשלחה / נכשלה (owner_notice sent / failed) · הפנייה נצפתה (seen_by_team)
 *   הפנייה בטיפול (in_handling) · הלקוח קיבל תשובה (customer_answer)
 * 7D.16 pilot (FINDINGS §1): the list_service_cases description said "owner_notified false: the notice failed,
 * so nobody has it yet", and the CEO told the owner "nobody saw it" while the case sat in the team inbox. And the
 * front desk asked a WhatsApp customer for a phone number the channel already had.
 * Real handoff, inbox route logic and service-case code on dummy data; the owner line (WhatsApp) is mocked; no
 * network, no model. he and it, different data each.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const reach = vi.hoisted(() => ({ wa: false }));
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async () => reach.wa),
}));

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const { handoffTool, handOff, setMode, teamReply, markHandoffSeen, retryHandoffNotices } = await import("../modules/handoff");

type Tool = { name: string; description: string; run: (x: object) => Promise<string> };
const listCases = async (ws: string, input: object = {}) => {
  const t = (buildTools(ws, ["read_data"], "agent") as unknown as Tool[]).find((x) => x.name === "list_service_cases")!;
  return JSON.parse(await t.run(input)) as { count: number; cases: Record<string, unknown>[] };
};
const caseOf = async (ws: string, id: string) => (await listCases(ws)).cases.find((c) => c.conversation === id)!;

function conv(ws: string, id: string, channel: "whatsapp" | "widget" | "email" | "phone", ext: string, text: string, contact = "") {
  db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, contact, created_at, updated_at) VALUES (?,?, 'agent', ?, ?, ?, ?, ?)").run(id, ws, channel, ext, contact, Date.now(), Date.now());
  db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(id, JSON.stringify(text), Date.now());
  return id;
}

beforeEach(() => {
  freshDb();
  reach.wa = false;
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','o@x.co','o','h',0)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

const DATA = {
  he1: { phone: "+972521119001", text: "אני רוצה החזר, זה לא בסדר", reason: "תלונה ובקשת החזר", summary: "לקוחה כועסת, רוצה החזר על צבע", reply: "שלום, זו ליאת. אני מטפלת בזה עכשיו" },
  it1: { phone: "+393471119002", text: "Voglio un rimborso, non va bene", reason: "reclamo e rimborso", summary: "cliente arrabbiata, chiede un rimborso sul colore", reply: "Buongiorno, sono Giulia. Me ne occupo io" },
} as const;

describe.each(["he1", "it1"] as const)("7D.17 N2 hand-off states (%s)", (ws) => {
  const d = DATA[ws];

  it("notification failed but saved: the tool result and the case say saved + failed, seen/handling/answer unknown, never 'nobody has it'", async () => {
    const c = conv(ws, `f-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    const out = await (handoffTool(ws, c, "Demo") as unknown as Tool).run({ reason: d.reason, summary: d.summary });
    expect(out).toMatch(/could not reach the owner/i);
    expect(out).toMatch(/saved in the team's inbox/);
    expect(out).toMatch(/not known whether anyone has seen it/i);
    // The WhatsApp number is known from the channel: never ask for it.
    expect(out).not.toMatch(/ask for one/i);
    expect(out).toMatch(/already known/i);
    const k = await caseOf(ws, c);
    expect(k).toMatchObject({ state: "waiting_for_person", owner_notified: false });
    expect(k.record).toEqual({ request_saved: "yes", owner_notice: "failed", owner_notice_retry: "retrying", seen_by_team: "unknown", in_handling: "unknown", customer_answer: "none_recorded" });
  });

  it("sent: the notice went out (provider accepted), which is not 'seen'", async () => {
    reach.wa = true;
    const c = conv(ws, `s-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    const out = await (handoffTool(ws, c, "Demo") as unknown as Tool).run({ reason: d.reason, summary: d.summary });
    expect(out).toMatch(/^Handed off/);
    expect(out).toMatch(/does not mean a person has read it/i);
    const k = await caseOf(ws, c);
    expect(k.owner_notified).toBe(true);
    expect(k.record).toMatchObject({ request_saved: "yes", owner_notice: "sent", owner_notice_via: "whatsapp", seen_by_team: "unknown", in_handling: "unknown", customer_answer: "none_recorded" });
  });

  it("a failed notice later retried successfully reads as sent", async () => {
    const c = conv(ws, `r-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    reach.wa = true;
    expect(await retryHandoffNotices(Date.now() + 11 * 60e3)).toBe(1);
    expect((await caseOf(ws, c)).record).toMatchObject({ owner_notice: "sent", owner_notice_via: "whatsapp" });
  });

  it("seen: a person of the team opened it in the inbox; an automation (API key) opening it is not a person", async () => {
    const c = conv(ws, `v-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    markHandoffSeen(ws, c, "api_key");
    expect((await caseOf(ws, c)).record).toMatchObject({ seen_by_team: "unknown" });
    markHandoffSeen(ws, c, "session");
    const k = await caseOf(ws, c);
    // Seen, and the notice still failed: both are true at once.
    expect(k.record).toMatchObject({ owner_notice: "failed", seen_by_team: "yes", in_handling: "unknown", customer_answer: "none_recorded" });
  });

  it("seen before a new hand-off of the same conversation does not count for the new one", async () => {
    const c = conv(ws, `n-${ws}`, "widget", "visitor-1", d.text);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    markHandoffSeen(ws, c, "session");
    setMode(ws, c, "ai");
    await new Promise((r) => setTimeout(r, 5));
    await handOff(ws, c, d.summary, d.reason, "Demo");
    expect((await caseOf(ws, c)).record).toMatchObject({ seen_by_team: "unknown", in_handling: "unknown" });
  });

  it("in handling: the team closed it or gave it back (a person acted); no reply means the answer is not recorded", async () => {
    const c = conv(ws, `h-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    setMode(ws, c, "closed");
    const k = await caseOf(ws, c);
    expect(k.state).toBe("closed_unanswered");
    expect(k.record).toMatchObject({ in_handling: "yes", handled_by: "closed_by_team", customer_answer: "none_recorded" });
  });

  it("answered: a team reply on WhatsApp is in handling and its delivery is what the outbox says (queued, not 'received')", async () => {
    const c = conv(ws, `a-${ws}`, "whatsapp", `whatsapp:${d.phone}`, d.text, d.phone);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    await teamReply(ws, c, d.reply, "Owner");
    let k = await caseOf(ws, c);
    expect(k.record).toMatchObject({ in_handling: "yes", handled_by: "team_replied" });
    // No WhatsApp sender in this dummy setup: the reply waits in the outbox.
    expect(["waiting_to_send", "send_failed"]).toContain((k.record as { customer_answer: string }).customer_answer);
    db().prepare("UPDATE outbox SET status = 'sent', sent_at = ? WHERE workspace_id = ? AND body = ?").run(Date.now(), ws, d.reply);
    k = await caseOf(ws, c);
    expect(k.record).toMatchObject({ customer_answer: "sent" });
  });

  it("answered in the website chat: stored in the chat, read by the customer not known", async () => {
    const c = conv(ws, `w-${ws}`, "widget", "visitor-2", d.text);
    await handOff(ws, c, d.summary, d.reason, "Demo");
    await teamReply(ws, c, d.reply, "Owner");
    expect((await caseOf(ws, c)).record).toMatchObject({ in_handling: "yes", customer_answer: "in_chat" });
  });

  it("unknown: a case with no notice record at all (older data) is never reported as sent or failed", async () => {
    const c = conv(ws, `u-${ws}`, "email", "cliente@example.com", d.text);
    db().prepare("UPDATE conversations SET mode = 'human', handoff_at = ?, handoff_summary = ? WHERE id = ?").run(Date.now(), d.reason, c);
    const k = await caseOf(ws, c);
    expect(k.owner_notified).toBeNull();
    expect(k.record).toEqual({ request_saved: "yes", owner_notice: "no_record", seen_by_team: "unknown", in_handling: "unknown", customer_answer: "none_recorded" });
  });

  it("contact details the channel has are never asked for; a website visitor without one is", async () => {
    const tool = (id: string) => handoffTool(ws, id, "Demo") as unknown as Tool;
    const mail = conv(ws, `e-${ws}`, "email", "cliente@example.com", d.text);
    expect(await tool(mail).run({ reason: d.reason, summary: d.summary })).not.toMatch(/ask for one/i);
    const call = conv(ws, `p-${ws}`, "phone", "CA123", d.text, d.phone);
    expect(await tool(call).run({ reason: d.reason, summary: d.summary })).not.toMatch(/ask for one/i);
    const web = conv(ws, `x-${ws}`, "widget", "visitor-3", d.text);
    expect(await tool(web).run({ reason: d.reason, summary: d.summary })).toMatch(/ask for one/i);
  });
});

describe("7D.17 N2 tool text", () => {
  it("list_service_cases no longer says a failed notice means nobody has it, and says unknown is not a fact", () => {
    const t = (buildTools("he1", ["read_data"], "agent") as unknown as Tool[]).find((x) => x.name === "list_service_cases")!;
    expect(t.description).not.toMatch(/nobody has it/);
    for (const k of ["request_saved", "owner_notice", "seen_by_team", "in_handling", "customer_answer", "unknown"]) expect(t.description).toContain(k);
  });
});
