/**
 * 7D.13 (launch blockers "duplicate action" and "obsolete action"): the team's own drafts.
 *
 * 1. Duplicate reminders. The system prepares a day-before reminder for every confirmed booking. When the
 *    owner also turns on the reminders agent's daily routine, the agent drafts its own reminder for the
 *    same booking: the customer got two. Now there is one reminder per booking per time, whoever drafts it
 *    first (idempotency key reminder:<booking>@<time>, unique in the database), even when both run at once.
 * 2. Drafts not withdrawn. The agent's reminder was not tied to the booking, so moving or cancelling the
 *    booking left it waiting; a follow-up stayed waiting after the lead answered; a quote follow-up stayed
 *    waiting after the quote was rejected. Now each is withdrawn, and sending a withdrawn one is refused.
 *
 * Scripted model (what the agent "writes" is fixed), real routine runner, outbox, booking and record code,
 * mock WhatsApp provider, dummy businesses (he1 Asia/Jerusalem, it1 Europe/Rome). No network.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const script = vi.hoisted(() => ({ sends: [] as Record<string, unknown>[], outputs: [] as string[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { tools: { name: string; run: (x: object) => Promise<string> }[] }) => {
      const send = opts.tools.find((t) => t.name === "send_message");
      if (send) for (const s of script.sends) script.outputs.push(await send.run(s));
      return { appended: [], text: script.outputs.join("\n") };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { setFetch, sendOutboxItem, twilioSignature } = await import("../channels");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { resetCatalog } = await import("../upgrades/catalog");
const { runRoutine } = await import("../scheduler");
const { saveApprovals } = await import("../approvals");
const booking = await import("../modules/booking");
const { utcToZoned } = await import("../../shared/booking");
const { buildTools } = await import("../modules/tools");
const { updateRecord } = await import("../modules/apps");
const { createApp } = await import("../index");
const { evidence } = await import("./evidence");

const sent: { to: string; body: string }[] = [];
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

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example", twilioSid: "AC1", twilioToken: "tok", twilioWhatsappFrom: "+97233333333" });
  resetCatalog();
  setDb(openDb(":memory:"));
  sent.length = 0;
  script.sends = [];
  script.outputs.length = 0;
  setFetch((async (_u: string, init: { body?: string }) => {
    const p = new URLSearchParams(String(init?.body ?? ""));
    sent.push({ to: p.get("To") ?? "", body: p.get("Body") ?? "" });
    return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  const d = db();
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('he1','מספרת הדגמה','he','business',0,'+972501111111'), ('it1','Salone Demo','it','business',0,'+393331111111')").run();
  d.prepare("UPDATE workspaces SET trial_ends_at = NULL").run();
  d.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('own','o@x.test','o','x',0,1)").run();
  for (const ws of ["he1", "it1"] as const) {
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(ws, "own", "owner");
    installTeam(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    // The owner turns on the reminders agent's daily routine.
    d.prepare("UPDATE routines SET enabled = 1 WHERE workspace_id = ? AND agent_id IN (SELECT id FROM agents WHERE catalog_key = 'reminders')").run(ws);
  }
}
beforeEach(fresh);

const at = Date.now();
function book(ws: "he1" | "it1", id: string, opts: { phone?: string; email?: string; hours?: number } = {}) {
  const start = at + (opts.hours ?? 24) * 3600e3;
  db()
    .prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,?,?,?,'confirmed','agent',0)")
    .run(id, ws, ws === "he1" ? "תספורת" : "Taglio", ws === "he1" ? "דנה" : "Giulia", opts.phone ?? "", opts.email ?? "", start, start + 45 * 60e3);
  return start;
}
const routineOf = (ws: string, key: string) =>
  (db().prepare("SELECT r.id FROM routines r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = ? AND a.catalog_key = ?").get(ws, key) as { id: string }).id;
const outbox = (ws: string) => db().prepare("SELECT id, recipient, body, status, error, ref FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; status: string; error: string; ref: string }[];
const live = (ws: string) => outbox(ws).filter((o) => ["pending", "sent", "failed", "sending"].includes(o.status));
const agentReminder = (ws: "he1" | "it1", to: string, channel = "whatsapp") => ({
  channel,
  to,
  ...(channel === "email" ? { subject: ws === "he1" ? "תזכורת" : "Promemoria" } : {}),
  body: ws === "he1" ? "היי דנה, תזכורת לתור שלך מחר. נא לאשר הגעה 🙏" : "Ciao Giulia, ti ricordiamo l'appuntamento di domani. Confermi?",
});

describe.each(["he1", "it1"] as const)("7D.13 one reminder per booking and time (%s)", (ws) => {
  it("R1 system reminder first, then the reminders agent's routine: one reminder", async () => {
    book(ws, `b1-${ws}`, { phone: PHONE[ws] });
    await booking.prepareReminders(at);
    script.sends = [agentReminder(ws, PHONE[ws])];
    await runRoutine(routineOf(ws, "reminders"));
    evidence(`R1-${ws}-system-then-agent`, { agentToolOutput: script.outputs, outbox: outbox(ws) });
    expect(live(ws), "the customer would get two reminders").toHaveLength(1);
  });

  it("R2 other data: e-mail customer, the agent's routine first (no booking id given), then the system: one reminder", async () => {
    book(ws, `b2-${ws}`, { email: MAIL[ws], hours: 20 });
    script.sends = [agentReminder(ws, MAIL[ws], "email")];
    await runRoutine(routineOf(ws, "reminders"));
    await booking.prepareReminders(at);
    evidence(`R2-${ws}-agent-then-system`, { agentToolOutput: script.outputs, outbox: outbox(ws) });
    expect(live(ws)).toHaveLength(1);
    // The agent's draft is the reminder of that booking at that time.
    expect(live(ws)[0].ref).toMatch(new RegExp(`^booking:b2-${ws}@`));
  });

  it("R3 both at once, twice (routine run twice in parallel with the system): still one", async () => {
    book(ws, `b3-${ws}`, { phone: PHONE[ws] });
    script.sends = [agentReminder(ws, PHONE[ws])];
    await Promise.all([runRoutine(routineOf(ws, "reminders")), booking.prepareReminders(at), runRoutine(routineOf(ws, "reminders"))]);
    evidence(`R3-${ws}-parallel`, { outbox: outbox(ws) });
    expect(live(ws)).toHaveLength(1);
  });

  it("R4 a moved booking gets one reminder for the new time, none for the old one", async () => {
    const start = book(ws, `b4-${ws}`, { phone: PHONE[ws] });
    script.sends = [agentReminder(ws, PHONE[ws])];
    await runRoutine(routineOf(ws, "reminders"));
    const w = utcToZoned(start + 2 * 3600e3, TZ[ws]);
    await booking.moveBooking(ws, `b4-${ws}`, w.date, w.time, { ignoreRules: true, by: "manual" });
    await booking.prepareReminders(at);
    script.outputs.length = 0;
    await runRoutine(routineOf(ws, "reminders"));
    evidence(`R4-${ws}-moved`, { outbox: outbox(ws), agentToolOutput: script.outputs });
    const waiting = live(ws);
    expect(waiting).toHaveLength(1);
    const moved = booking.getBooking(ws, `b4-${ws}`)!;
    expect(moved.starts_at).not.toBe(start);
    expect(waiting[0].ref).toBe(`booking:b4-${ws}@${moved.starts_at}`);
  });
});

describe.each([["he1", "he-beauty"], ["it1", "it-lessons"]] as const)("7D.13 an industry template's reminders agent and the system: one reminder (%s, %s)", (ws, template) => {
  it("R5 the template's reminders routine and the system reminder for the same booking: one", async () => {
    installTemplate(ws, template);
    const tplAgent = db()
      .prepare("SELECT a.id FROM agents a JOIN routines r ON r.agent_id = a.id WHERE a.workspace_id = ? AND a.catalog_key LIKE 'industry.%' AND a.tools LIKE '%messaging%' LIMIT 1")
      .get(ws) as { id: string };
    db().prepare("UPDATE routines SET enabled = 1 WHERE agent_id = ?").run(tplAgent.id);
    book(ws, `t1-${ws}`, { phone: PHONE[ws], hours: 26 });
    await booking.prepareReminders(at);
    script.sends = [agentReminder(ws, PHONE[ws])];
    const routine = (db().prepare("SELECT id FROM routines WHERE agent_id = ?").get(tplAgent.id) as { id: string }).id;
    await runRoutine(routine);
    evidence(`R5-${ws}-${template}`, { agentToolOutput: script.outputs, outbox: outbox(ws) });
    expect(live(ws)).toHaveLength(1);
  });

  it("R6 not over-matched: the same agent's review request (marketing) to someone with a booking tomorrow is not taken for the reminder", async () => {
    installTemplate(ws, template);
    const tplAgent = db()
      .prepare("SELECT a.id FROM agents a JOIN routines r ON r.agent_id = a.id WHERE a.workspace_id = ? AND a.catalog_key LIKE 'industry.%' AND a.tools LIKE '%messaging%' LIMIT 1")
      .get(ws) as { id: string };
    db().prepare("UPDATE routines SET enabled = 1 WHERE agent_id = ?").run(tplAgent.id);
    book(ws, `t2-${ws}`, { phone: PHONE[ws], hours: 26 });
    await booking.prepareReminders(at);
    script.sends = [{ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "נשמח לביקורת על הביקור הקודם" : "Ci lasci una recensione?", purpose: "marketing" }];
    await runRoutine((db().prepare("SELECT id FROM routines WHERE agent_id = ?").get(tplAgent.id) as { id: string }).id);
    expect(live(ws)).toHaveLength(2);
  });
});

describe.each(["he1", "it1"] as const)("7D.13 the team's drafts are withdrawn when they no longer apply (%s)", (ws) => {
  it("D1 the reminders agent's draft is withdrawn when the booking is cancelled; sending it is refused", async () => {
    book(ws, `c1-${ws}`, { phone: PHONE[ws] });
    script.sends = [agentReminder(ws, PHONE[ws])];
    await runRoutine(routineOf(ws, "reminders"));
    const id = outbox(ws).at(-1)!.id;
    await booking.setBookingStatus(ws, `c1-${ws}`, "cancelled");
    const st = outbox(ws).find((o) => o.id === id)!;
    db().prepare("UPDATE outbox SET status = 'pending' WHERE id = ?").run(id); // the owner reopens it and presses send
    await expect(sendOutboxItem(ws, id)).rejects.toThrow();
    evidence(`D1-${ws}-cancelled`, { afterCancel: st, provider: sent });
    expect(st.status).toBe("discarded");
    expect(sent).toEqual([]);
  });

  it("D2 a follow-up drafted before the lead answered is withdrawn when the lead writes in", async () => {
    // A lead from the public form, a follow-up waits for approval; then the lead writes on WhatsApp.
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','whatsapp',?,'t',0,0)").run(`cv-${ws}`, ws, `whatsapp:${PHONE[ws]}`);
    const followup = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = 'followup'").get(ws) as { id: string }).id;
    const tools = buildTools(ws, ["messaging"], "Agent", undefined, false, { agentId: followup, agentKey: "followup" }) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    await tools.find((t) => t.name === "send_message")!.run({ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "רצינו לבדוק אם ראית את ההצעה" : "Volevamo sapere se hai visto il preventivo" });
    const id = outbox(ws).at(-1)!.id;
    const front = (db().prepare("SELECT public_token FROM agents WHERE workspace_id = ? AND catalog_key = 'frontdesk'").get(ws) as { public_token: string }).public_token;
    const url = `https://app.example/hooks/whatsapp/${front}`;
    const params = { From: `whatsapp:${PHONE[ws]}`, To: "whatsapp:+97233333333", Body: ws === "he1" ? "היי, יש לי שאלה על המחיר" : "Ciao, ho una domanda sul prezzo" };
    const r = await fetch(`${base}/hooks/whatsapp/${front}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("tok", url, params) }, body: new URLSearchParams(params).toString() });
    expect(r.status).toBe(200);
    await new Promise((res) => setTimeout(res, 50));
    const st = outbox(ws).find((o) => o.id === id)!;
    evidence(`D2-${ws}-lead-replied`, { followup: st });
    expect(st.status).toBe("discarded");
  });

  it("D3 other data: a quote follow-up is withdrawn when the quote is marked rejected", async () => {
    installTemplate(ws, ws === "he1" ? "he-trades" : "it-trades");
    const app = db().prepare("SELECT id FROM apps WHERE workspace_id = ? LIMIT 1").get(ws) as { id: string };
    const rec = "q-" + ws;
    db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES (?,?,?,'quotes',?, 'user', 0, 0)").run(rec, app.id, ws, JSON.stringify({ client_name: "Demo", phone: PHONE[ws], description: "x", amount: 1200, status: ws === "he1" ? "נשלחה" : "Inviato" }));
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,NULL,'agent','whatsapp',?,'t',0,0)").run(`cq-${ws}`, ws, `whatsapp:${PHONE[ws]}`);
    const tools = buildTools(ws, ["messaging"], "Agent", undefined, false, {}) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    await tools.find((t) => t.name === "send_message")!.run({ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "רק מוודאים לגבי הצעת המחיר ששלחנו" : "Solo per sapere del preventivo inviato" });
    const id = outbox(ws).at(-1)!.id;
    updateRecord(ws, rec, { status: ws === "he1" ? "נדחתה" : "Rifiutato" });
    const st = outbox(ws).find((o) => o.id === id)!;
    evidence(`D3-${ws}-quote-rejected`, { followup: st });
    expect(st.status).toBe("discarded");
  });

  it("D4 not over-withdrawn: the reminder for tomorrow stays when the person books another time", async () => {
    book(ws, `k1-${ws}`, { phone: PHONE[ws] });
    script.sends = [agentReminder(ws, PHONE[ws])];
    await runRoutine(routineOf(ws, "reminders"));
    const reminder = outbox(ws).at(-1)!.id;
    const w = utcToZoned(at + 7 * 864e5, TZ[ws]);
    booking.createBooking(ws, { service: "x", date: w.date, time: w.time, customer_name: "Demo", phone: PHONE[ws], source: "manual" } as never, { ignoreRules: true });
    expect(outbox(ws).find((o) => o.id === reminder)!.status).toBe("pending");
  });

  it("D5 not over-withdrawn: an answer the care agent drafted to what the person wrote stays when they write again", async () => {
    const front = (db().prepare("SELECT public_token FROM agents WHERE workspace_id = ? AND catalog_key = 'frontdesk'").get(ws) as { public_token: string }).public_token;
    const url = `https://app.example/hooks/whatsapp/${front}`;
    const write = async (Body: string) => {
      const params = { From: `whatsapp:${PHONE[ws]}`, To: "whatsapp:+97233333333", Body };
      await fetch(`${base}/hooks/whatsapp/${front}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("tok", url, params) }, body: new URLSearchParams(params).toString() });
      await new Promise((res) => setTimeout(res, 50));
    };
    await write(ws === "he1" ? "חויבתי פעמיים" : "Mi avete addebitato due volte");
    const care = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = 'care'").get(ws) as { id: string }).id;
    const tools = buildTools(ws, ["messaging"], "Agent", undefined, false, { agentId: care, agentKey: "care" }) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    await tools.find((t) => t.name === "send_message")!.run({ channel: "whatsapp", to: PHONE[ws], body: ws === "he1" ? "בדקנו: החיוב הכפול יבוטל" : "Abbiamo verificato: il doppio addebito sarà annullato", purpose: "service" });
    const id = outbox(ws).at(-1)!.id;
    await write(ws === "he1" ? "?" : "?");
    expect(outbox(ws).find((o) => o.id === id)!.status).toBe("pending");
  });
});
