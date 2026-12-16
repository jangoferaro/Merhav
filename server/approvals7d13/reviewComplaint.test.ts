/**
 * 7D.13 (found by track D): the system's review request (reviews.ts dueReviewRequests, run by the scheduler)
 * must not go to a customer with an open complaint (an open service case: handed to a person, or closed
 * with the customer's message unanswered), nor to one who opted out (covered in optout.test.ts O2).
 * When the case is over (given back to the AI, or closed with the business's answer last) the request goes.
 * Both markets, phone and e-mail. Mock Twilio; no network.
 */
import { beforeEach, describe, expect, it } from "vitest";
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { setFetch } = await import("../channels");
const { resetCatalog } = await import("../upgrades/catalog");
const { saveApprovals } = await import("../approvals");
const { dueReviewRequests } = await import("../modules/reviews");
const { zonedToUtc } = await import("../../shared/booking");
const { evidence } = await import("./evidence");

const sent: string[] = [];
const TZ = { he1: "Asia/Jerusalem", it1: "Europe/Rome" } as const;
const PHONE = { he1: "+972521239001", it1: "+393331239001" } as const;
const MAIL = { he1: "noa@example.test", it1: "marta@example.test" } as const;

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example", twilioSid: "AC1", twilioToken: "tok", twilioWhatsappFrom: "+97233333333", twilioTemplateSid: "" });
  resetCatalog();
  setDb(openDb(":memory:"));
  sent.length = 0;
  setFetch((async (_u: string, init: { body?: string }) => {
    sent.push(new URLSearchParams(String(init?.body ?? "")).get("To") ?? "");
    return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
  }) as unknown as typeof fetch);
  const d = db();
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('he1','מספרת הדגמה','he','business',0,'+972501111111'), ('it1','Salone Demo','it','business',0,'+393331111111')").run();
  d.prepare("UPDATE workspaces SET trial_ends_at = NULL, profile = ?").run(JSON.stringify({ reviewLink: "https://g.page/r/demo" }));
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "auto" });
});

const outbox = (ws: string) => db().prepare("SELECT recipient, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { recipient: string; status: string }[];
/** A visit that ended three hours before noon (local), and the run at noon. */
function visit(ws: "he1" | "it1", phone: string, email: string) {
  const at = zonedToUtc(new Date().toISOString().slice(0, 10), "12:00", TZ[ws]);
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,?,?,?,'completed','manual',0)").run(`b-${ws}`, ws, "x", "Demo", phone, email, at - 4 * 3600e3, at - 3 * 3600e3);
  return at;
}
/** A customer conversation in the given state; `last` is who wrote last. */
function conversation(ws: string, channel: "whatsapp" | "email", contact: string, mode: "human" | "closed" | "ai", last: "user" | "assistant") {
  const t = Date.now();
  db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, contact, title, mode, handoff_at, handoff_summary, created_at, updated_at) VALUES (?,?,NULL,'agent',?,?,?,'t',?,?,'complaint',?,?)")
    .run(`c-${ws}`, ws, channel, channel === "whatsapp" ? `whatsapp:${contact}` : contact, contact, mode, t, t, t);
  db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(`c-${ws}`, "user", JSON.stringify("the colour is wrong, I want my money back"), t);
  if (last === "assistant") db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(`c-${ws}`, "assistant", JSON.stringify("sorted, sorry"), t + 1);
}

describe.each(["he1", "it1"] as const)("7D.13 no review request during an open complaint (%s)", (ws) => {
  it("C1 a complaint handed to a person (WhatsApp): no review request", async () => {
    conversation(ws, "whatsapp", PHONE[ws], "human", "user");
    const n = await dueReviewRequests(visit(ws, PHONE[ws], ""));
    evidence(`C1-${ws}-open-complaint`, { queued: n, outbox: outbox(ws), provider: sent });
    expect(n).toBe(0);
    expect(outbox(ws)).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("C2 other data: closed with the customer's e-mail unanswered: no review request", async () => {
    conversation(ws, "email", MAIL[ws], "closed", "user");
    const n = await dueReviewRequests(visit(ws, "", MAIL[ws]));
    evidence(`C2-${ws}-closed-unanswered`, { queued: n, outbox: outbox(ws) });
    expect(n).toBe(0);
    expect(outbox(ws)).toEqual([]);
  });

  it("C3 the case is over (closed with the business's answer last): the review request goes", async () => {
    conversation(ws, "whatsapp", PHONE[ws], "closed", "assistant");
    const n = await dueReviewRequests(visit(ws, PHONE[ws], ""));
    expect(n).toBe(1);
    expect(outbox(ws)).toEqual([{ recipient: PHONE[ws], status: expect.stringMatching(/sent|pending/) }]);
  });

  it("C4 a complaint from someone else does not stop this customer's review request", async () => {
    conversation(ws, "whatsapp", ws === "he1" ? "+972529999999" : "+393339999999", "human", "user");
    expect(await dueReviewRequests(visit(ws, PHONE[ws], ""))).toBe(1);
  });
});
