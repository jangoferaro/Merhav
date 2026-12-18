/**
 * 7D.17-N4: one test per front-desk gap found by the multi-message harness (frontdesk.test.ts). Each failed on the base
 * code (4f3e541) and passes with the fix. Free: fake model, in-memory database, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { openDb, setDb, db } = await import("../db");
const { zonedToUtc } = await import("../../shared/booking");
type Tool = { name: string; run: (x: object) => Promise<string> };

const TZ = { he: "Asia/Jerusalem", it: "Europe/Rome" } as const;
const NOW = (m: "he" | "it") => zonedToUtc("2027-01-10", "09:00", TZ[m]);
let H: typeof import("./harness");
let booking: typeof import("../modules/booking");
let agents: typeof import("../modules/agents");
let biz: Record<"he" | "it", Awaited<ReturnType<typeof import("./harness").business>>>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setDb(openDb(":memory:"));
  H = await import("./harness");
  booking = await import("../modules/booking");
  agents = await import("../modules/agents");
  H.setClock(NOW("he"));
  biz = { he: await H.business("he"), it: await H.business("it") };
});

const tool = (ws: string, name: string, customer?: { verifiedContact?: string; channelPhone?: string }, conv = "c1") => (booking.bookingTools(ws, conv, customer) as unknown as Tool[]).find((t) => t.name === name)!;
const SVC = { he: "תספורת", it: "Taglio" } as const;

describe.each(["he", "it"] as const)("[%s] front-desk gaps", (m) => {
  beforeEach(() => H.setClock(NOW(m)));

  it("GAP-1 the WhatsApp sender arrives as 'whatsapp:+…': the verified contact is the bare number, so the customer's own bookings are found", async () => {
    const { ws } = biz[m];
    const n = m === "he" ? "+972521119001" : "+393331119001";
    expect(agents.verifiedContact("whatsapp", `whatsapp:${n}`)).toBe(n);
    expect(agents.verifiedContact("widget", `whatsapp:${n}`)).toBeUndefined();
    expect(agents.verifiedContact("phone", n)).toBeUndefined(); // a caller ID is still not proof
    booking.createBooking(ws, { service: SVC[m], date: "2027-01-12", time: "10:00", customer_name: "X", phone: n, source: "public" });
    const out = await tool(ws, "find_booking", { verifiedContact: agents.verifiedContact("whatsapp", `whatsapp:${n}`) }, "other-conv").run({ contact: n });
    expect(out).toMatch(/^id \S+: /);
  });

  it("GAP-2 the number the customer writes or calls from is the contact of a new booking or waiting-list place; it never opens someone's bookings", async () => {
    const { ws } = biz[m];
    const n = m === "he" ? "+972521119002" : "+393331119002";
    expect(agents.channelPhone("whatsapp", `whatsapp:${n}`)).toBe(n);
    expect(agents.channelPhone("phone", n)).toBe(n);
    expect(agents.channelPhone("widget", n)).toBeUndefined();
    expect(agents.channelPhone("email", n)).toBeUndefined();
    const out = await tool(ws, "book_appointment", { channelPhone: n }).run({ service: SVC[m], date: "2027-01-12", time: "10:00", customer_name: "Dana" });
    expect(out).toMatch(/^Booked: id /);
    expect((db().prepare("SELECT phone FROM bookings WHERE workspace_id = ?").get(ws) as { phone: string }).phone).toBe(n);
    // Without a channel number (site chat), still asked first.
    await expect(tool(ws, "book_appointment", {}).run({ service: SVC[m], date: "2027-01-12", time: "11:00", customer_name: "Dana" })).rejects.toThrow(/Ask for a phone number/);
    const w = await tool(ws, "join_waitlist", { channelPhone: n }).run({ customer_name: "Dana", service: SVC[m] });
    expect(w).toMatch(/^On the waiting list/);
    // A phone call's caller ID gives a contact for a new booking, but no lookup: another conversation's booking stays hidden.
    expect(await tool(ws, "find_booking", { channelPhone: n }, "call-2").run({ contact: n })).not.toMatch(/^id /);
  });

  it("GAP-2b on WhatsApp the request tells the desk the number it already has; site chat and e-mail requests do not carry it", async () => {
    const { desk } = biz[m];
    const n = m === "he" ? "+972521119003" : "+393331119003";
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
    await agents.runAgentTurn({ agent: desk, channel: "whatsapp", history: [], userText: "hi", conversationId: "wa1", customerContact: `whatsapp:${n}` });
    const sys = String((calls[0] as { system: unknown }).system);
    expect(sys).toContain(`The customer is writing from WhatsApp number ${n}: that is their phone number.`);
    expect(sys).not.toContain("whatsapp:+");
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
    await agents.runAgentTurn({ agent: desk, channel: "widget", history: [], userText: "hi", conversationId: "w1" });
    expect(String((calls[0] as { system: unknown }).system)).not.toContain("The customer is writing from WhatsApp number");
  });

  it("GAP-3 a 7-day availability look shows every open day (at most 40 times), and says when it is a sample", async () => {
    const { ws } = biz[m];
    const out = await tool(ws, "check_availability", {}).run({ service: SVC[m], from_date: m === "he" ? "2027-01-17" : "2027-01-18", days: 7 });
    const days = new Set(H.slotsIn(out).map((x) => x.slice(0, 10)));
    expect(days.size).toBe(6); // he: Sun-Fri; it: Mon-Sat
    expect(H.slotsIn(out).length).toBeLessThanOrEqual(40);
    expect(out).toContain("A sample spread over each day");
    // One day: the full list, no sample note (unchanged).
    const one = await tool(ws, "check_availability", {}).run({ service: SVC[m], from_date: "2027-01-20", days: 1 });
    expect(H.slotsIn(one)).toHaveLength(17);
    expect(one).not.toContain("A sample");
    expect(booking.spread([1, 2, 3].map((x) => ({ date: "d", x })), 40)).toHaveLength(3);
  });

  it("GAP-4 a customer chat that finds nothing is told why (unverified identity), never just 'no appointments'", async () => {
    const { ws } = biz[m];
    const widget = await tool(ws, "find_booking", {}).run({ contact: "0521234567" });
    expect(widget).toMatch(/identity is not verified/);
    expect(widget).toMatch(/don't say they have none/);
    const wa = await tool(ws, "find_booking", { verifiedContact: "+972500000000" }).run({ contact: "x@y.co" });
    expect(wa).toMatch(/don't say they have none/);
    // The team side is unchanged.
    expect(await tool(ws, "find_booking").run({ contact: "0521234567" })).toBe("No upcoming appointments for that contact.");
  });

  it("GAP-5 one calendar (no staff set up): a repeated booking is the same booking; a taken time and a taken move come back with free times, in English like every tool result", async () => {
    const { ws } = biz[m];
    const req = { service: SVC[m], date: "2027-01-12", time: "10:00", customer_name: "A", phone: m === "he" ? "0521110001" : "3331110001" };
    const first = await tool(ws, "book_appointment", {}).run(req);
    expect(first).toMatch(/^Booked: id /);
    const again = await tool(ws, "book_appointment", {}).run(req);
    expect(again).toMatch(/^Already booked \(nothing new was made\): id /);
    expect(again).toContain(H.idIn(first));
    // Another customer, another conversation, the same time.
    const other = await tool(ws, "book_appointment", {}, "c2").run({ ...req, customer_name: "B", phone: m === "he" ? "0521110002" : "3331110002" });
    expect(other).toMatch(/^Not booked: 2027-01-12 10:00 is not free/);
    expect(other).toMatch(/Nearest free times: 2027-01-12 \d\d:\d\d/);
    expect(other).not.toMatch(/[\u0590-\u05FF]/);
    // A move onto a taken time.
    const b2 = await tool(ws, "book_appointment", {}, "c2").run({ ...req, time: "12:00", customer_name: "B", phone: m === "he" ? "0521110002" : "3331110002" });
    const moved = await tool(ws, "reschedule_booking", {}, "c2").run({ booking_id: H.idIn(b2), contact: "x", date: "2027-01-12", time: "10:00" });
    expect(moved).toMatch(/^Not moved \(the booking stays as it was\): 2027-01-12 10:00 is not free\. Nearest free times/);
    expect((db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status = 'confirmed'").get(ws) as { n: number }).n).toBe(2);
  });
});
