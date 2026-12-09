import { describe, expect, it, vi } from "vitest";

vi.mock("./modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => true) }));

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { setPhoneFetch } = await import("./modules/phoneNumbers");
const { requestCallback, dueCallbacks, callEnded, callbackReady, inCallingHours, nextCallTime, callbackOpener, callbackRow } = await import("./modules/leadCallback");
const { phoneMinutesThisMonth } = await import("./plans");
const { notifyOwner } = await import("./modules/ownerline");

Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://app.example" });
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('c','מוסך אבי','he','business',0), ('n','בלי מספר','he','business',0), ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO agents (id, workspace_id, name, role, public_token, created_at) VALUES ('a1','c','דנה','manager','tok-c',0)").run();
db().prepare("INSERT INTO phone_numbers (workspace_id, number, sid, agent_id, created_at) VALUES ('c','+97231234567','PN1','a1',0)").run();

const calls: Record<string, string>[] = [];
setPhoneFetch((async (_url: string, init: { body: URLSearchParams }) => {
  calls.push(Object.fromEntries(init.body));
  return new Response(JSON.stringify({ sid: `CA${calls.length}` }), { status: 201 });
}) as unknown as typeof fetch);

const tue11 = Date.UTC(2026, 11, 8, 9, 0); // Tuesday 11:00 in Israel
const sat11 = Date.UTC(2026, 11, 12, 9, 0); // Saturday

describe("lead callback", () => {
  it("is offered only with the add-on and a business number", () => {
    expect(callbackReady("c")).toBe(true);
    expect(callbackReady("n")).toBe(false);
    expect(callbackReady("f")).toBe(false);
    expect(() => requestCallback("n", { name: "x", phone: "0541234567" })).toThrow();
  });

  it("keeps to calling hours: never on Shabbat, Friday until 13", () => {
    expect(inCallingHours("c", tue11)).toBe(true);
    expect(inCallingHours("c", sat11)).toBe(false);
    expect(inCallingHours("c", Date.UTC(2026, 11, 11, 12, 0))).toBe(false); // Friday 14:00
    const next = nextCallTime("c", sat11);
    expect(new Date(next).getUTCDay()).toBe(0); // Sunday
    expect(inCallingHours("c", next)).toBe(true);
  });

  it("calls from the business number, opens by saying who calls and why, and tells the owner", async () => {
    const r = requestCallback("c", { name: "מאיה כהן", phone: "054-123-4567", note: "טיפול 10,000" }, tue11);
    expect(r.due).toBe(tue11);
    await new Promise((ok) => setTimeout(ok, 0)); // the call is placed right away
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ To: "+972541234567", From: "+97231234567" });
    expect(calls[0].Url).toMatch(/^https:\/\/app\.example\/hooks\/voice\/tok-c\/callback\//);
    expect(notifyOwner).toHaveBeenCalled();
    const row = db().prepare("SELECT * FROM lead_callbacks").get() as { id: string; status: string };
    expect(row.status).toBe("calling");
    const opener = callbackOpener(callbackRow(row.id)!);
    expect(opener).toContain("מאיה");
    expect(opener).toContain("מוסך אבי");
    expect(opener).toContain("AI");
    // The same person asking again soon is not called twice.
    expect(requestCallback("c", { name: "מאיה", phone: "0541234567" }, tue11 + 60e3).duplicate).toBe(true);
  });

  it("tries once more when nobody answers, then tells the owner; unanswered calls cost no minutes", async () => {
    const row = db().prepare("SELECT id FROM lead_callbacks").get() as { id: string };
    callEnded(row.id, "no-answer", tue11);
    expect(callbackRow(row.id)!.status).toBe("queued");
    expect(await dueCallbacks(tue11 + 11 * 60e3)).toBe(1);
    callEnded(row.id, "busy", tue11 + 12 * 60e3);
    expect(callbackRow(row.id)!.status).toBe("failed");
    expect(db().prepare("SELECT COUNT(*) n FROM phone_calls").get()).toEqual({ n: 0 });
  });

  it("waits for calling hours, and doesn't use the receptionist's minutes", async () => {
    const r = requestCallback("c", { name: "יוסי", phone: "0529998877" }, sat11);
    expect(r.due).toBeGreaterThan(sat11);
    expect(await dueCallbacks(sat11)).toBe(0);
    expect(await dueCallbacks(r.due)).toBe(1);
    db().prepare("UPDATE phone_calls SET started_at = ?, last_at = ?").run(Date.now(), Date.now() + 5 * 60e3);
    expect(phoneMinutesThisMonth("c")).toBe(0);
  });
});

describe("Israeli holidays", () => {
  it("knows the holidays and their eves by the Hebrew calendar", async () => {
    const { israeliHoliday, israeliHolidayEve } = await import("./modules/leadCallback");
    expect(israeliHoliday("2026-09-12")).toBe(true); // Rosh Hashanah
    expect(israeliHoliday("2026-09-21")).toBe(true); // Yom Kippur
    expect(israeliHoliday("2027-04-22")).toBe(true); // Pesach
    expect(israeliHoliday("2026-05-22")).toBe(true); // Shavuot
    expect(israeliHolidayEve("2026-09-20")).toBe(true); // Yom Kippur eve
    expect(israeliHoliday("2026-09-15")).toBe(false);
    // Yom Kippur 2026 is a Monday: no calls; the eve (Sunday) only until 13:00.
    expect(inCallingHours("c", Date.UTC(2026, 8, 21, 8, 0))).toBe(false);
    expect(inCallingHours("c", Date.UTC(2026, 8, 20, 8, 0))).toBe(true); // 11:00
    expect(inCallingHours("c", Date.UTC(2026, 8, 20, 12, 0))).toBe(false); // 15:00
  });
});
