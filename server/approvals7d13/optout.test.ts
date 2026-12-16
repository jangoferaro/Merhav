/**
 * 7D.13 (launch blocker "action without required approval (consent)"): no marketing after an opt-out, on
 * every send path. 7D.12 checked the opt-out when an agent queued a marketing message and again at send.
 * Checked here, path by path: the system's review requests and come-back invitations (queued without a
 * purpose, so never checked), a lead who answered "STOP" to a follow-up (not on the broadcast list, so the
 * answer was not recorded at all), an e-mail answer "unsubscribe"/"cancellami" (no e-mail opt-out existed),
 * the held rest of a long WhatsApp marketing message (delivered by the very "הסרה" reply), and the words
 * people use. Service messages (a booking reminder, an answer) are never blocked.
 * Real routes and modules, mock providers (fetch), dummy businesses. No network.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, runToolLoop: vi.fn(async () => ({ appended: [], text: "ok" })) };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { setFetch, sendOutboxItem, twilioSignature, marketingOptedOut } = await import("../channels");
const { installTeam } = await import("../modules/team");
const { resetCatalog } = await import("../upgrades/catalog");
const { saveApprovals } = await import("../approvals");
const { buildTools } = await import("../modules/tools");
const { dueReviewRequests } = await import("../modules/reviews");
const { dueRecalls } = await import("../modules/recall");
const { saveBookingSettings, getBookingSettings, prepareReminders } = await import("../modules/booking");
const { OPT_OUT } = await import("../modules/broadcast");
const { zonedToUtc } = await import("../../shared/booking");
const { emailHookKey } = await import("../modules/agents");
const { createApp } = await import("../index");
const { evidence } = await import("./evidence");

const sent: { to: string; body: string; template: boolean }[] = [];
let server: Server;
let base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const PHONE = { he1: "+972521230001", it1: "+393331230001" } as const;
const MAIL = { he1: "dana@example.test", it1: "giulia@example.test" } as const;
const TZ = { he1: "Asia/Jerusalem", it1: "Europe/Rome" } as const;
const STOP = { he1: "הסרה", it1: "disiscrivimi" } as const;

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example", twilioSid: "AC1", twilioToken: "tok", twilioWhatsappFrom: "+97233333333", twilioTemplateSid: "" });
  resetCatalog();
  setDb(openDb(":memory:"));
  sent.length = 0;
  setFetch((async (_u: string, init: { body?: string }) => {
    const p = new URLSearchParams(String(init?.body ?? ""));
    sent.push({ to: p.get("To") ?? "", body: p.get("Body") ?? p.get("ContentVariables") ?? "", template: p.has("ContentSid") });
    return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  const d = db();
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('he1','מספרת הדגמה','he','business',0,'+972501111111'), ('it1','Salone Demo','it','business',0,'+393331111111')").run();
  d.prepare("UPDATE workspaces SET trial_ends_at = NULL, profile = ? ").run(JSON.stringify({ reviewLink: "https://g.page/r/demo" }));
  d.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('own','o@x.test','o','x',0,1)").run();
  for (const ws of ["he1", "it1"] as const) {
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(ws, "own", "owner");
    installTeam(ws);
    saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "auto" });
    d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','whatsapp',?, 't',0,0)").run(`c-${ws}`, ws, `whatsapp:${PHONE[ws]}`);
    d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','email',?, 't',0,0)").run(`e-${ws}`, ws, MAIL[ws]);
  }
}
beforeEach(fresh);

const front = (ws: string) => (db().prepare("SELECT public_token, id FROM agents WHERE workspace_id = ? AND catalog_key = 'frontdesk'").get(ws) as { public_token: string; id: string });
async function writeWhatsApp(ws: "he1" | "it1", Body: string) {
  const tok = front(ws).public_token;
  const url = `https://app.example/hooks/whatsapp/${tok}`;
  const params = { From: `whatsapp:${PHONE[ws]}`, To: "whatsapp:+97233333333", Body };
  const r = await fetch(`${base}/hooks/whatsapp/${tok}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("tok", url, params) }, body: new URLSearchParams(params).toString() });
  expect(r.status).toBe(200);
  await new Promise((res) => setTimeout(res, 60));
}
const outbox = (ws: string) => db().prepare("SELECT id, recipient, body, status, error, purpose FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; status: string; error: string; purpose: string }[];
const sendTool = (ws: string, agentKey: string) =>
  (buildTools(ws, ["messaging"], "Agent", undefined, false, { agentKey }) as unknown as { name: string; run: (x: object) => Promise<string> }[]).find((t) => t.name === "send_message")!;
const toCustomer = (ws: "he1" | "it1") => sent.filter((s) => s.to === `whatsapp:${PHONE[ws]}` || s.to === MAIL[ws]);

describe.each(["he1", "it1"] as const)("7D.13 no marketing after an opt-out, on every path (%s)", (ws) => {
  it("O1 a lead answers a follow-up with the opt-out word: recorded, and the next marketing message is not queued", async () => {
    await sendTool(ws, "followup").run({ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "מבצע: 10% הנחה השבוע" : "Promo: 10% di sconto", purpose: "marketing" });
    await writeWhatsApp(ws, STOP[ws]);
    const out = await sendTool(ws, "retention").run({ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "מתגעגעים! 15% הנחה" : "Ci manchi! 15% di sconto" });
    evidence(`O1-${ws}-lead-stop`, { optedOut: marketingOptedOut(ws, PHONE[ws]), toolOutput: out, outbox: outbox(ws), provider: sent });
    expect(marketingOptedOut(ws, PHONE[ws])).toBe(true);
    expect(out).toMatch(/not queued/i);
  });

  it("O2 the system's review request is not sent after an opt-out; it was queued without a purpose", async () => {
    const t = zonedToUtc(new Date().toISOString().slice(0, 10), "12:00", TZ[ws]);
    db().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, opted_out_at) VALUES (?,?,'','reply',0,?)").run(ws, PHONE[ws], t - 864e5);
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,'',?,?,'completed','manual',0)").run(`rv-${ws}`, ws, "x", "Demo", PHONE[ws], t - 4 * 3600e3, t - 3 * 3600e3);
    await dueReviewRequests(t);
    evidence(`O2-${ws}-review-request`, { outbox: outbox(ws), provider: toCustomer(ws) });
    expect(toCustomer(ws)).toEqual([]);
    expect(outbox(ws).filter((o) => o.status === "pending" || o.status === "sent")).toEqual([]);
  });

  it("O3 other data: a come-back invitation is not sent to someone who withdrew their form consent", async () => {
    const at = zonedToUtc("2027-03-01", "11:00", TZ[ws]);
    saveBookingSettings(ws, { ...getBookingSettings(ws).settings, enabled: true, recall: true, recallWeeks: 6 });
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,'',?,?,'completed','manual',0)").run(`rc-${ws}`, ws, "x", "Demo", PHONE[ws], at - 43 * 864e5, at - 43 * 864e5 + 3600e3);
    const app = db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES (?,?,?,?,?,1,0,0)").run(`ap-${ws}`, ws, `crm-${ws}`, "CRM", JSON.stringify({ name: "CRM", entities: [] }));
    void app;
    db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,'leads',?,0,0)").run(`r-${ws}`, `ap-${ws}`, ws, JSON.stringify({ phone: PHONE[ws] }));
    db().prepare("INSERT INTO consents (id, workspace_id, app_id, record_id, purpose, granted, text, locale, created_at, withdrawn_at) VALUES (?,?,?,?,'marketing',1,'yes',?,0,?)").run(`cs-${ws}`, ws, `ap-${ws}`, `r-${ws}`, ws === "he1" ? "he" : "it", at - 864e5);
    await dueRecalls(at);
    evidence(`O3-${ws}-recall`, { outbox: outbox(ws), provider: toCustomer(ws) });
    expect(toCustomer(ws)).toEqual([]);
  });

  it("O4 an e-mail answer 'unsubscribe' / 'cancellami' stops marketing e-mails (queue and send)", async () => {
    const agent = front(ws);
    db().prepare("UPDATE workspaces SET owner_whatsapp = owner_whatsapp").run();
    const draft = await sendTool(ws, "email").run({ channel: "email", to: MAIL[ws], subject: "Promo", body: ws === "he1" ? "מבצע חורף" : "Saldi d'inverno" });
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "auto" });
    void draft;
    const r = await fetch(`${base}/hooks/email/${agent.public_token}?key=${emailHookKey(agent.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: MAIL[ws], subject: "Re: Promo", text: ws === "he1" ? "unsubscribe\n\n> מבצע חורף" : "cancellami\n\n> Saldi" }) });
    expect(r.status).toBe(200);
    const queued = await sendTool(ws, "email").run({ channel: "email", to: MAIL[ws], subject: "Promo 2", body: "x" });
    evidence(`O4-${ws}-email-optout`, { optedOut: marketingOptedOut(ws, MAIL[ws]), queued, outbox: outbox(ws) });
    expect(marketingOptedOut(ws, MAIL[ws])).toBe(true);
    expect(queued).toMatch(/not queued/i);
  });

  it("O5 the held rest of a long WhatsApp marketing message is not delivered by the opt-out reply itself", async () => {
    // Outside the 24-hour window the business template carries the first part; the rest waits for a reply.
    Object.assign(ENV, { twilioTemplateSid: "HX1" });
    db().prepare("DELETE FROM wa_inbound").run();
    const long = (ws === "he1" ? "מבצע ענק לחורף! " : "Grande promo d'inverno! ").repeat(80);
    const out = await sendTool(ws, "retention").run({ channel: "whatsapp", to: PHONE[ws], body: long });
    expect(out).toMatch(/Sent/);
    const before = sent.length;
    await writeWhatsApp(ws, STOP[ws]);
    const after = sent.slice(before).filter((s) => s.to === `whatsapp:${PHONE[ws]}`);
    evidence(`O5-${ws}-held-rest`, { afterReply: after });
    expect(after.some((s) => s.body.startsWith("…"))).toBe(false);
  });

  it("O6 not over-blocking: the booking reminder (service) still goes to someone who opted out of marketing", async () => {
    db().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, opted_out_at) VALUES (?,?,'','reply',0,1)").run(ws, PHONE[ws]);
    const start = Date.now() + 24 * 3600e3;
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,'',?,?,'confirmed','manual',0)").run(`sv-${ws}`, ws, "x", "Demo", PHONE[ws], start, start + 3600e3);
    await prepareReminders(Date.now());
    expect(outbox(ws).at(-1)!.status).toBe("sent");
    expect(toCustomer(ws)).toHaveLength(1);
  });

  it("O7 the words people use to opt out are recognized (and ordinary words are not)", () => {
    for (const w of ["הסרה", "הסר", "הסירו אותי", "תסירו אותי", "STOP", "Stop.", "stop", "unsubscribe", "cancellami", "disiscrivimi", "Basta!", "rimuovimi", "annulla iscrizione"]) expect(OPT_OUT.test(w), w).toBe(true);
    for (const w of ["אל תעצרו", "stop by tomorrow?", "basta così il taglio", "מתי אפשר להסיר את הגבס?"]) expect(OPT_OUT.test(w), w).toBe(false);
  });
});

it("O8 a marketing message already queued when the person opts out by e-mail is not sent (it)", async () => {
  const id = Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, purpose, created_at) VALUES ('it1','email',?,'Promo','x','marketing',0)").run(MAIL.it1).lastInsertRowid);
  const agent = front("it1");
  await fetch(`${base}/hooks/email/${agent.public_token}?key=${emailHookKey(agent.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: MAIL.it1, subject: "unsubscribe", text: "please" }) });
  await expect(sendOutboxItem("it1", id)).rejects.toThrow();
  const row = db().prepare("SELECT status, error FROM outbox WHERE id = ?").get(id) as { status: string; error: string };
  evidence("O8-it1-queued-then-email-optout", row);
  expect(row.status).toBe("failed");
  expect(row.error).toMatch(/opted out/);
});

it("O9 a broadcast skips someone on the list who withdrew their consent on a form (he)", async () => {
  const b = await import("../modules/broadcast");
  const calls: string[] = [];
  b.setBroadcastFetch((async (url: string, init: { body?: unknown }) => {
    if (url.endsWith("/Content")) return new Response(JSON.stringify({ sid: "HX1" }), { status: 201 });
    if (url.endsWith("/ApprovalRequests/whatsapp")) return new Response("{}", { status: 201 });
    if (url.endsWith("/ApprovalRequests")) return new Response(JSON.stringify({ whatsapp: { status: "approved" } }));
    calls.push(String((init.body as URLSearchParams).get("To")));
    return new Response(JSON.stringify({ sid: `SM${calls.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  b.addContacts("he1", { contacts: [{ name: "a", phone: PHONE.he1 }, { name: "b", phone: "+972521230002" }], consent: true });
  db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES ('ap','he1','crm','CRM','{}',1,0,0)").run();
  db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES ('r1','ap','he1','leads',?,0,0)").run(JSON.stringify({ phone: PHONE.he1 }));
  db().prepare("INSERT INTO consents (id, workspace_id, app_id, record_id, purpose, granted, text, locale, created_at, withdrawn_at) VALUES ('c1','he1','ap','r1','marketing',1,'yes','he',0,1)").run();
  await b.submitBroadcast("he1", "מבצע חורף לכל הלקוחות");
  const t0 = Date.now() + 5 * 60e3;
  await b.dueBroadcasts(t0);
  await b.dueBroadcasts(t0 + 3 * 60e3);
  evidence("O9-he1-broadcast", { sentTo: calls });
  expect(calls.some((c) => c.includes(PHONE.he1))).toBe(false);
  expect(calls.some((c) => c.includes("+972521230002"))).toBe(true);
});
