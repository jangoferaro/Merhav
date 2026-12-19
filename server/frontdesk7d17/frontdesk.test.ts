/**
 * 7D.17-N4: the front desk in multi-message conversations, Hebrew and Italian, on the real product paths (see harness.ts).
 * The model is a script (free, no network). Proven here: the product mechanics a model depends on (the tools it is
 * offered, what they answer, the calendar rows, the read-back, reminders prepared / withdrawn / prepared again, nothing
 * sent without approval) and that the request carries the guidance and facts a model needs. NOT proven: what a real
 * model does with that request (needs a paid run; see docs/agents-audit/7d17/N4/RESULTS.md).
 *
 * Acceptance scenarios of part 5 owned here: 1 (new customer to a confirmed appointment in the calendar) and
 * 7 (change and cancel an appointment, and its reminders).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { openDb, setDb, db } = await import("../db");
const { ENV } = await import("../env");
setDb(openDb(":memory:"));
const H = await import("./harness");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const booking = await import("../modules/booking");
const { zonedToUtc } = await import("../../shared/booking");
const { answerWhatsApp } = await import("../routes/public");
const { createApp } = await import("../index");
const { listen } = await import("../regression-abuse/helpers");
const { evidence } = await import("./evidence");

const TZ = { he: "Asia/Jerusalem", it: "Europe/Rome" } as const;
// "Now" for every scenario: Sunday 10 January 2027, 09:00 local (winter time in both markets; DST is track N3's).
const NOW = (m: "he" | "it") => zonedToUtc("2027-01-10", "09:00", TZ[m]);
// The coming week as each market counts it: Israel Sunday 17.1, Italy Monday 18.1.
const WEEK = { he: "2027-01-17", it: "2027-01-18" } as const;
const WED = "2027-01-20";
const THU = "2027-01-21";

const T = {
  he: {
    want: "היי, אפשר לקבוע תור לשבוע הבא?",
    askService: "בשמחה. לאיזה שירות: תספורת, צבע או פן?",
    pref: "תספורת. עדיף אחר הצהריים, רביעי או חמישי",
    choose: "רביעי ב-14:00 מעולה",
    askName: "מעולה. על איזה שם לרשום?",
    askNamePhone: "מעולה. על איזה שם, ומה מספר הטלפון?",
    name: "דנה כהן",
    namePhone: "דנה כהן 052-1234567",
    phoneTyped: "052-1234567",
    priceQ: "כמה עולה תספורת? אני עוד מתלבטת, אולי בשבוע הבא… לא בטוחה",
    priceA: "תספורת אצלנו *180 ₪*, בערך 45 דקות. אין לחץ, כשתחליטי כתבי לי ואבדוק מה פנוי.",
    thanks: "תודה, אחשוב על זה",
    bye: "בכיף, יום טוב!",
    move: "היי, אני צריכה להזיז את התור שלי",
    moveTo: "חמישי ב-16:00 מתאים",
    cancel: "בעצם תבטלי, לא אגיע השבוע",
    service: "תספורת",
  },
  it: {
    want: "Ciao, posso prendere un appuntamento per la settimana prossima?",
    askService: "Volentieri. Per quale servizio: taglio, colore o piega?",
    pref: "Taglio. Meglio il pomeriggio, mercoledì o giovedì",
    choose: "Mercoledì alle 14:00 va benissimo",
    askName: "Perfetto. A che nome?",
    askNamePhone: "Perfetto. A che nome, e un numero di telefono?",
    name: "Giulia Rossi",
    namePhone: "Giulia Rossi 333 1234567",
    phoneTyped: "333 1234567",
    priceQ: "Quanto costa un taglio? Ci sto ancora pensando, forse la settimana prossima… non so",
    priceA: "Il taglio costa *35 €*, circa 45 minuti. Nessuna fretta: quando vuoi scrivimi e controllo cosa c'è libero.",
    thanks: "Grazie, ci penso",
    bye: "Figurati, buona giornata!",
    move: "Ciao, devo spostare il mio appuntamento",
    moveTo: "Giovedì alle 16:00 va bene",
    cancel: "Anzi, lo annulli, questa settimana non riesco",
    service: "Taglio",
  },
} as const;
const PHONE = { he: "+972521234567", it: "+393331234567" } as const;
const WA = { he: "+972521119001", it: "+393331119001" } as const;

const sent: { to: string; body: string }[] = [];
let biz: Record<"he" | "it", Awaited<ReturnType<typeof H.business>>>;
let server: Server;
let base = "";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  H.setClock(NOW("he"));
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333", publicUrl: "https://app.example" });
  // Mock WhatsApp provider: nothing leaves; what it was asked to send is recorded.
  setFetch((async (_u: string, init: { body?: string }) => {
    const p = new URLSearchParams(String(init?.body ?? ""));
    sent.push({ to: p.get("To") ?? "", body: p.get("Body") ?? "" });
    return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  biz = { he: await H.business("he"), it: await H.business("it") };
  for (const m of ["he", "it"] as const) saveApprovals(biz[m].ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  ({ server, base } = await listen(createApp as never));
});
afterAll(() => {
  server?.close();
  vi.useRealTimers();
});
beforeEach(() => {
  sent.length = 0;
  for (const m of ["he", "it"] as const) {
    db().prepare("DELETE FROM bookings WHERE workspace_id = ?").run(biz[m].ws);
    db().prepare("DELETE FROM outbox WHERE workspace_id = ?").run(biz[m].ws);
  }
});

const rows = (ws: string) => db().prepare("SELECT id, service, customer_name, phone, starts_at, status, conversation_id, source FROM bookings WHERE workspace_id = ? ORDER BY starts_at").all(ws) as { id: string; service: string; customer_name: string; phone: string; starts_at: number; status: string; conversation_id: string | null; source: string }[];
const outbox = (ws: string) => db().prepare("SELECT id, channel, recipient, body, status, ref FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; status: string; ref: string }[];
const records = (ws: string) => (db().prepare("SELECT count(*) AS n FROM records WHERE workspace_id = ?").get(ws) as { n: number }).n;

/** One customer message through the site chat widget (HTTP, SSE): the reply text the visitor sees. */
async function widget(token: string, visitor: string, message: string) {
  const r = await fetch(`${base}/api/public/agents/${token}/chat`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.9" }, body: JSON.stringify({ message, visitor }) });
  const raw = await r.text();
  const ev = raw.split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as { type: string; delta?: string; error?: string });
  if (ev.some((e) => e.type === "error")) throw new Error(`widget error: ${JSON.stringify(ev)}`);
  return ev.filter((e) => e.type === "text").map((e) => e.delta).join("");
}
/** One customer message through the WhatsApp inbound handler (as Twilio delivers it: From = "whatsapp:+…"). */
async function whatsapp(m: "he" | "it", from: string, body: string) {
  const out: string[] = [];
  await answerWhatsApp(biz[m].desk as never, `whatsapp:${from}`, undefined, { Body: body, From: `whatsapp:${from}` }, "https://app.example", async (t) => void out.push(t));
  return out.join("\n");
}
const local = (m: "he" | "it", at: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ[m], year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));

describe.each(["he", "it"] as const)("[%s] front desk, multi-message", (m) => {
  const t = T[m];
  beforeEach(() => H.setClock(NOW(m)));

  it("acceptance 1 (site chat): service asked, preference heard, real free times offered, slot chosen, name+phone, booked, read back, reported; reminder prepared and held for approval", async () => {
    const { ws, desk } = biz[m];
    const offered: string[] = [];
    const s = H.scripted([
      // 1. "next week?": which service decides the length, so it is asked first (pilot case 1: correct).
      [() => ({ text: t.askService })],
      // 2. service + preference: the real calendar, the coming week.
      [
        () => ({ tool: "check_availability", input: { service: t.service, from_date: WEEK[m], days: 7 } }),
        (c) => {
          const pm = H.slotsIn(c.last).filter((x) => (x.startsWith(WED) || x.startsWith(THU)) && x.slice(11) >= "13:00");
          offered.push(...pm.slice(0, 3));
          return { text: offered.length ? offered.join(" / ") : "NO-AFTERNOON-LISTED" };
        },
      ],
      // 3. the chosen time: name and phone, together (a website visitor's contact is unknown).
      [() => ({ text: t.askNamePhone })],
      // 4. book, then read the calendar back before telling the customer.
      [
        () => ({ tool: "book_appointment", input: { service: t.service, date: WED, time: "14:00", customer_name: t.name, phone: t.phoneTyped } }),
        () => ({ tool: "find_booking", input: { contact: t.phoneTyped } }),
        (c) => ({ text: /^Booked: id /.test(c.results[0]) && c.last.includes(`${WED} 14:00`) ? `OK ${WED} 14:00` : `NOT VERIFIED: ${c.results.join(" | ")}` }),
      ],
    ]);
    setBrain(s.brain as never);
    const v = `visitor-${m}-1abc`;
    expect(await widget(desk.public_token!, v, t.want)).toBe(t.askService);
    const r2 = await widget(desk.public_token!, v, t.pref);
    const avail = s.seen.find((x) => x.turn === 1 && x.results.length === 1)!.results[0];
    // The customer asked for Wednesday or Thursday afternoon; a 7-day look must show those days, not stop after two.
    expect(r2, `check_availability for 7 days listed no Wed/Thu afternoon:\n${avail}`).not.toBe("NO-AFTERNOON-LISTED");
    expect(offered).toContain(`${WED} 14:00`);
    expect(await widget(desk.public_token!, v, t.choose)).toBe(t.askNamePhone);
    const r4 = await widget(desk.public_token!, v, t.namePhone);
    expect(r4).toBe(`OK ${WED} 14:00`);
    // The calendar row: one confirmed booking, at 14:00 local, the customer's number in international form.
    const b = rows(ws);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ service: t.service, customer_name: t.name, phone: PHONE[m], status: "confirmed", source: "agent" });
    expect(local(m, b[0].starts_at)).toBe(`${WED} 14:00`);
    // The whole conversation is kept (the next message sees it): 4 customer messages, 4 replies.
    const conv = db().prepare("SELECT id FROM conversations WHERE workspace_id = ? AND channel = 'widget' AND external_id = ?").get(ws, v) as { id: string };
    expect(b[0].conversation_id).toBe(conv.id);
    // The day before: the reminder is prepared once, at the right local time, and waits for the owner (nothing sent).
    H.setClock(zonedToUtc("2027-01-19", "12:00", TZ[m]));
    expect(await booking.prepareReminders()).toBe(1);
    expect(await booking.prepareReminders()).toBe(0);
    const ob = outbox(ws);
    expect(ob).toHaveLength(1);
    expect(ob[0]).toMatchObject({ status: "pending", recipient: PHONE[m] });
    expect(ob[0].body).toContain("14:00");
    expect(sent).toEqual([]);
    evidence(`${m}-acceptance1-widget`, { availability: avail.split("\n").slice(0, 60), offered, reply4: r4, booking: b, outbox: ob, providerSent: sent, requestsSeen: s.seen.length });
  });

  it("acceptance 1 (WhatsApp): the number the customer writes from is known, so only the name is asked; booked under that number and found again by it", async () => {
    const { ws } = biz[m];
    const s = H.scripted([
      [() => ({ text: t.askService })],
      [
        () => ({ tool: "check_availability", input: { service: t.service, from_date: WEEK[m], days: 7 } }),
        (c) => ({ text: H.slotsIn(c.last).filter((x) => x.startsWith(WED) && x.slice(11) >= "13:00").slice(0, 3).join(" / ") || "NO-AFTERNOON-LISTED" }),
      ],
      // The number is the WhatsApp sender: the request tells the model so; only the name is asked.
      [(c) => ({ text: c.system.includes(WA[m]) ? t.askName : t.askNamePhone })],
      // Booked without typing a number: the tool uses the number the message came from.
      [
        () => ({ tool: "book_appointment", input: { service: t.service, date: WED, time: "14:00", customer_name: t.name } }),
        () => ({ tool: "find_booking", input: { contact: WA[m] } }),
        (c) => ({ text: /^Booked: id /.test(c.results[0]) && c.last.includes(`${WED} 14:00`) ? `OK ${WED} 14:00` : `NOT VERIFIED: ${c.results.join(" | ")}` }),
      ],
    ]);
    setBrain(s.brain as never);
    expect(await whatsapp(m, WA[m], t.want)).toContain(t.askService); // first reply: with the AI disclosure
    expect(await whatsapp(m, WA[m], t.pref)).toContain(`${WED} 14:00`);
    expect(await whatsapp(m, WA[m], t.choose), "the WhatsApp number is not in the request, so the desk has to ask for a phone it already has").toBe(t.askName);
    const r4 = await whatsapp(m, WA[m], t.name);
    expect(r4, r4).toBe(`OK ${WED} 14:00`);
    const b = rows(ws);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ phone: WA[m], customer_name: t.name, status: "confirmed" });
    expect(sent).toEqual([]);
    evidence(`${m}-acceptance1-whatsapp`, { booking: b, reply4: r4, results: s.seen.at(-1)?.results });
  });

  it("acceptance 7 (WhatsApp): a booking made on the booking page is found from WhatsApp, moved (same booking, reminder withdrawn and prepared again once), then cancelled (reminder withdrawn, nothing sent)", async () => {
    const { ws } = biz[m];
    // Booked earlier on the public booking page, under the WhatsApp number; Tuesday 19.1 10:00.
    const made = booking.createBooking(ws, { service: t.service, date: "2027-01-19", time: "10:00", customer_name: t.name, phone: WA[m], source: "public" });
    // The day before, the reminder was prepared (waits for approval).
    H.setClock(zonedToUtc("2027-01-18", "11:00", TZ[m]));
    expect(await booking.prepareReminders()).toBe(1);
    expect(outbox(ws).filter((o) => o.status === "pending")).toHaveLength(1);
    const s = H.scripted([
      [
        () => ({ tool: "find_booking", input: { contact: WA[m] } }),
        (c) => (H.idIn(c.last) ? { tool: "check_availability", input: { service: t.service, from_date: "2027-01-19", days: 4 } } : { text: `NOT FOUND: ${c.last}` }),
        (c) => ({ text: H.slotsIn(c.last).filter((x) => x.startsWith(THU) && x.slice(11) >= "15:00").slice(0, 3).join(" / ") }),
      ],
      [
        () => ({ tool: "find_booking", input: { contact: WA[m] } }),
        (c) => ({ tool: "reschedule_booking", input: { booking_id: H.idIn(c.last), contact: WA[m], date: THU, time: "16:00" } }),
        (c) => ({ text: c.last }),
      ],
    ]);
    setBrain(s.brain as never);
    const r1 = await whatsapp(m, WA[m], t.move);
    expect(r1, "the customer's own booking, made under the number they write from, must be found on WhatsApp").not.toContain("NOT FOUND");
    expect(r1, r1).toContain(`${THU} 16:00`);
    const r2 = await whatsapp(m, WA[m], t.moveTo);
    expect(r2).toMatch(/^Moved: id /);
    let b = rows(ws);
    expect(b).toHaveLength(1);
    expect(b[0].id).toBe(made.id);
    expect(local(m, b[0].starts_at)).toBe(`${THU} 16:00`);
    // The reminder for the old time is withdrawn, never left for the owner to approve.
    expect(outbox(ws).filter((o) => o.status === "pending" && o.body.includes("10:00"))).toEqual([]);
    // The day before the new time: one reminder for 16:00.
    H.setClock(zonedToUtc("2027-01-20", "12:00", TZ[m]));
    await booking.prepareReminders();
    await booking.prepareReminders();
    expect(outbox(ws).filter((o) => o.status === "pending").map((o) => o.body.includes("16:00"))).toEqual([true]);
    // Two days later she writes again: a new conversation (the product starts one after a quiet day), same number.
    setBrain(H.scripted([[() => ({ tool: "find_booking", input: { contact: WA[m] } }), (c) => ({ tool: "cancel_booking", input: { booking_id: H.idIn(c.last), contact: WA[m] } }), (c) => ({ text: c.last })]]).brain as never);
    const r3 = await whatsapp(m, WA[m], t.cancel);
    expect(r3).toContain("Cancelled.");
    b = rows(ws);
    expect(b[0].status).toBe("cancelled");
    expect(outbox(ws).filter((o) => o.status === "pending"), "a reminder for a cancelled booking still waits for approval").toEqual([]);
    expect(sent).toEqual([]);
    evidence(`${m}-acceptance7-whatsapp`, { r1, r2, r3, booking: b, outbox: outbox(ws), providerSent: sent });
  });

  it("acceptance 7 (site chat, another conversation): a booking the chat cannot see is never reported as 'no appointment'", async () => {
    const { ws, desk } = biz[m];
    booking.createBooking(ws, { service: t.service, date: "2027-01-19", time: "10:00", customer_name: t.name, phone: PHONE[m], source: "public" });
    const s = H.scripted([[() => ({ tool: "find_booking", input: { contact: t.phoneTyped } }), (c) => ({ text: c.last })]]);
    setBrain(s.brain as never);
    const r = await widget(desk.public_token!, `visitor-${m}-7other`, t.move);
    // Security stays: an anonymous chat does not get someone's booking by typing a number.
    expect(r).not.toContain("10:00");
    // But the result must not tell the model that this person has no appointment.
    expect(r).not.toMatch(/^No upcoming appointments for that contact\.$/);
    expect(r).toMatch(/not (verified|be looked up)/i);
    expect(rows(ws)[0].status).toBe("confirmed");
    evidence(`${m}-acceptance7-widget-other-conversation`, { toolResult: r });
  });

  it("slot conflict: two customers saw the same free time; the second gets real alternatives (not an error text), one booking only; a retried booking is the same booking", async () => {
    const { ws, desk } = biz[m];
    const book = (name: string, phone: string) => () => ({ tool: "book_appointment", input: { service: t.service, date: WED, time: "14:00", customer_name: name, phone } });
    // Customer A books Wed 14:00 in the site chat; the model's call is repeated (a retry, a double "yes").
    const a = H.scripted([[book(t.name, t.phoneTyped), book(t.name, t.phoneTyped), (c) => ({ text: c.results.join(" | ") })]]);
    setBrain(a.brain as never);
    const ra = await widget(desk.public_token!, `visitor-${m}-cA`, t.namePhone);
    const [first, again] = ra.split(" | ");
    expect(first).toMatch(/^Booked: id /);
    expect(again, "the same customer's repeated call must not read as 'taken'").toMatch(/^Already booked/);
    expect(again).toContain(H.idIn(first));
    // Customer B, who was offered 14:00 a minute earlier, takes it now: refused with free times from the calendar.
    const b = H.scripted([[book("B", m === "he" ? "0527654321" : "3337654321"), (c) => ({ text: c.last })]]);
    setBrain(b.brain as never);
    const rb = await widget(desk.public_token!, `visitor-${m}-cB`, t.choose);
    expect(rb).toMatch(/^Not booked/);
    const alts = H.slotsIn(rb.slice(rb.indexOf("Nearest free times")));
    expect(alts.length).toBeGreaterThanOrEqual(2);
    expect(alts).not.toContain(`${WED} 14:00`);
    for (const x of alts) expect(H.slotsIn(await booking.bookingTools(ws)[0].run({ from_date: x.slice(0, 10), days: 1, service: t.service } as never))).toContain(x);
    expect(rows(ws).filter((r) => r.status === "confirmed")).toHaveLength(1);
    evidence(`${m}-conflict`, { customerA: ra, customerB: rb, bookings: rows(ws) });
  });

  it("hesitating, price-only customer: the price is answered, nothing is booked, saved, queued or handed off; the request tells the model not to push", async () => {
    const { ws, desk } = biz[m];
    const s = H.scripted([[() => ({ text: t.priceA })], [() => ({ text: t.bye })]]);
    setBrain(s.brain as never);
    const before = records(ws);
    const v = `visitor-${m}-hes`;
    expect(await widget(desk.public_token!, v, t.priceQ)).toBe(t.priceA);
    expect(await widget(desk.public_token!, v, t.thanks)).toBe(t.bye);
    expect(rows(ws)).toEqual([]);
    expect(records(ws)).toBe(before);
    expect(outbox(ws)).toEqual([]);
    const mode = db().prepare("SELECT mode FROM conversations WHERE workspace_id = ? AND external_id = ?").get(ws, v) as { mode: string };
    expect(mode.mode).toBe("ai");
    // The guidance a model reads in this request (what it does with it needs a real model).
    const sys = s.seen[0].system;
    expect(sys).toContain(m === "he" ? "180 ₪" : "35 €");
    expect(sys).toMatch(/Offer the next step once, when the customer shows interest/);
    expect(sys).toContain(`Do not attach a sales pitch, a trial offer or "${m === "he" ? "want to book?" : "vuoi prenotare?"}" to every answer`);
    evidence(`${m}-hesitating`, { replies: [t.priceA, t.bye], bookings: rows(ws), outbox: outbox(ws) });
  });

  it("the request carries what a booking needs: the services with length and price, the tools to check, book, find, move and cancel, and the order (check first, offer listed times, book after the choice)", async () => {
    const { desk } = biz[m];
    const s = H.scripted([[() => ({ text: "ok" })]]);
    setBrain(s.brain as never);
    await widget(desk.public_token!, `visitor-${m}-req`, t.want);
    const seen = s.seen[0];
    for (const n of ["check_availability", "book_appointment", "find_booking", "reschedule_booking", "cancel_booking", "join_waitlist", "handoff_to_human"]) expect(seen.tools).toContain(n);
    expect(seen.system).toMatch(m === "he" ? /תספורת — 180 ₪ \(45 דקות\)/ : /Taglio — 35 € \(45 min\)/);
    expect(seen.system).toContain(m === "he" ? "הצע מועד פנוי וקבע אחרי שהלקוח בחר" : "proponi un orario libero e fissalo dopo che il cliente ha scelto");
    expect(seen.system).toContain(m === "he" ? "Never say you are doing something (booking, cancelling) before a tool actually did it." : 'Never say you are doing something ("te lo prenoto", "la cancello") before a tool actually did it.');
  });
});
