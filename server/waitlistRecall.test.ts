import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { openDb, setDb, db, newId } from "./db";
import { zonedToUtc } from "../shared/booking";
import { bookingTools, createBooking, getBookingSettings, saveBookingSettings, setBookingStatus } from "./modules/booking";
import { addToWaitlist, dueWaitlist, listWaitlist } from "./modules/waitlist";
import { dueForRecall, dueRecalls } from "./modules/recall";
import { isPaused, setPaused } from "./modules/pause";
import { conversationMode } from "./modules/handoff";
import { findOrCreateConversation } from "./modules/agents";
import { queueMessage, saveApprovals, getApprovals } from "./approvals";
import { handleOptOut } from "./modules/broadcast";
import { weeklySummary } from "./modules/brief";

setDb(openDb(":memory:"));

/** A Monday 5–11 days from now (Israel works on Mondays), as YYYY-MM-DD. */
function nextMonday() {
  const d = new Date(Date.now() + 5 * 864e5);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = nextMonday();
const outbox = (ws: string) => db().prepare("SELECT recipient, body, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { recipient: string; body: string; status: string }[];

function business(id: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, profile, created_at) VALUES (?,'סטודיו נועה','he',?,0)").run(id, JSON.stringify({ services: [{ name: "פילאטיס", price: "120 ₪", duration: "60 דק'" }, { name: "עיסוי", price: "250 ₪", duration: "60 דק'" }] }));
  saveBookingSettings(id, { ...getBookingSettings(id).settings, enabled: true, stepMinutes: 60 });
}

describe("waiting list", () => {
  it("offers a cancelled time to the first who wait for that day and service, with a link to that day", async () => {
    business("w");
    const taken = createBooking("w", { service: "פילאטיס", date: DAY, time: "10:00", customer_name: "רונית", phone: "052-1112233", source: "manual" });
    // Four people wait: three for that day and service, one only for another service.
    addToWaitlist("w", { customer_name: "דנה", phone: "050-0000001", service: "פילאטיס", from_date: DAY, to_date: DAY });
    addToWaitlist("w", { customer_name: "מיכל", phone: "050-0000002", service: "עיסוי", from_date: DAY, to_date: DAY });
    addToWaitlist("w", { customer_name: "יעל", phone: "050-0000003", from_date: DAY, to_date: DAY });
    addToWaitlist("w", { customer_name: "שירה", phone: "050-0000004", service: "פילאטיס", from_date: DAY, to_date: DAY });
    addToWaitlist("w", { customer_name: "נוי", phone: "050-0000005", service: "פילאטיס", from_date: DAY, to_date: DAY });
    // The same person again: one entry, not two.
    addToWaitlist("w", { customer_name: "דנה", phone: "0500000001", service: "פילאטיס", from_date: DAY, to_date: DAY });
    expect(listWaitlist("w")).toHaveLength(5);

    await setBookingStatus("w", taken.id, "cancelled");
    const sent = outbox("w");
    // The first three who fit (in order), never the one waiting for another service.
    expect(sent.map((m) => m.recipient)).toEqual(["+972500000001", "+972500000003", "+972500000004"]);
    expect(sent[0].body).toContain(`/b/${getBookingSettings("w").publicToken}?date=${DAY}&service=`);
    expect(sent[0].body).toContain("10:00");
    // The owner's message rule holds: by default they wait for approval.
    expect(sent.every((m) => m.status === "pending")).toBe(true);
    expect(listWaitlist("w").filter((e) => e.status === "offered")).toHaveLength(3);

    // Whoever books is off the list; the others stay.
    createBooking("w", { service: "פילאטיס", date: DAY, time: "10:00", customer_name: "יעל", phone: "050-0000003", source: "public" });
    expect(listWaitlist("w").map((e) => e.customer_name)).not.toContain("יעל");
  });

  it("joins through the team, only with consent details and the business's own services", async () => {
    const tools = bookingTools("w", "conv-1", { verifiedContact: undefined });
    const join = tools.find((t) => t.name === "join_waitlist")!;
    expect(String(await join.run({ customer_name: "x", phone: "050-0000009", service: "צביעת שיער" }))).toMatch(/Not added/);
    await expect(join.run({ customer_name: "x" })).rejects.toThrow();
    expect(String(await join.run({ customer_name: "אור", phone: "050-0000009", service: "עיסוי" }))).toMatch(/On the waiting list/);
    expect(String(await join.run({ customer_name: "אור", phone: "050-0000010", service: "פילאטיס" }))).toMatch(/On the waiting list/);
    expect(String(await join.run({ customer_name: "אור", phone: "050-0000011", service: "פילאטיס" }))).toMatch(/two places/);
  });

  it("from the public booking page, and not when the owner turned it off", async () => {
    const { createApp } = await import("./index");
    const server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const token = getBookingSettings("w").publicToken;
    const post = (body: object) => fetch(`${base}/api/public/booking/${token}/waitlist`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await (await fetch(`${base}/api/public/booking/${token}`)).json()).waitlist).toBe(true);
      expect((await post({ customer_name: "גל", phone: "050-0000020", service: "לא קיים", from_date: DAY })).status).toBe(400);
      const ok = await post({ customer_name: "גל", phone: "050-0000020", service: "עיסוי", from_date: DAY });
      expect(ok.status).toBe(200);
      saveBookingSettings("w", { ...getBookingSettings("w").settings, waitlist: false });
      expect((await post({ customer_name: "גל", phone: "050-0000021", from_date: DAY })).status).toBe(404);
      saveBookingSettings("w", { ...getBookingSettings("w").settings, waitlist: true });
    } finally {
      server.close();
    }
  });

  it("lets entries go when their days are over", () => {
    db().prepare("UPDATE waitlist SET to_date = '2020-01-01' WHERE workspace_id = 'w' AND customer_name = 'גל'").run();
    dueWaitlist();
    expect(listWaitlist("w").map((e) => e.customer_name)).not.toContain("גל");
  });
});

describe("the next appointment at the right time", () => {
  // A Monday at 11:00 in Israel: inside daytime hours.
  const at = zonedToUtc("2027-03-01", "11:00", "Asia/Jerusalem");
  const DAYMS = 864e5;
  const visit = (ws: string, name: string, phone: string, daysAgo: number, status = "completed") =>
    db()
      .prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,'','',?,?,?,'manual',?)")
      .run(newId(), ws, "פילאטיס", name, phone, at - daysAgo * DAYMS, at - daysAgo * DAYMS + 3600e3, status, at - daysAgo * DAYMS - DAYMS);

  it("invites a regular by their own rhythm and a newer customer after the chosen weeks, once", async () => {
    business("r");
    visit("r", "רגילה", "+972501000001", 60);
    visit("r", "רגילה", "+972501000001", 30); // every 30 days: due now
    visit("r", "חדשה", "+972501000002", 43); // one visit, 6 weeks ago: due
    visit("r", "מוקדם", "+972501000003", 20); // one visit, too soon
    visit("r", "יש תור", "+972501000004", 50);
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, created_at) VALUES ('fut','r','פילאטיס','יש תור','+972501000004','','',?,?,'confirmed','manual',?)").run(at + 5 * DAYMS, at + 5 * DAYMS + 3600e3, at);
    visit("r", "ישנה", "+972501000005", 200); // long gone: the weekly brief, not an invitation

    // Off by default.
    expect(await dueRecalls(at)).toBe(0);
    saveBookingSettings("r", { ...getBookingSettings("r").settings, recall: true, recallWeeks: 6 });
    expect(dueForRecall("r", at).map((c) => c.name).sort()).toEqual(["חדשה", "רגילה"]);
    expect(await dueRecalls(at)).toBe(2);
    const sent = outbox("r");
    expect(sent.map((m) => m.recipient).sort()).toEqual(["+972501000001", "+972501000002"]);
    expect(sent[0].body).toMatch(/הסר/);
    expect(sent[0].body).toContain(`/b/${getBookingSettings("r").publicToken}`);
    // Not twice.
    expect(await dueRecalls(at + 3600e3)).toBe(0);
    // Not at night.
    db().prepare("DELETE FROM recalls").run();
    expect(await dueRecalls(zonedToUtc("2027-03-01", "23:00", "Asia/Jerusalem"))).toBe(0);
  });

  it("never again to someone who asked to stop", async () => {
    db().prepare("DELETE FROM recalls").run();
    await dueRecalls(at);
    expect(handleOptOut("r", "whatsapp:+972501000002", "הסר")).toBe(true);
    expect(dueForRecall("r", at + 70 * DAYMS).map((c) => c.phone)).not.toContain("+972501000002");
    // A stranger writing "stop" is not put on any list.
    expect(handleOptOut("r", "whatsapp:+972509999999", "stop")).toBe(false);
  });
});

describe("pause", () => {
  it("hands every conversation to people and keeps every message for approval", async () => {
    business("p");
    const conv = findOrCreateConversation("p", null, "agent", "whatsapp", "whatsapp:+972502000001", "x");
    expect(conversationMode(conv)).toBe("ai");
    saveApprovals("p", { ...getApprovals("p"), messages: "auto" });
    setPaused("p", true, "טל");
    expect(isPaused("p")).toBe(true);
    expect(conversationMode(conv)).toBe("human");
    expect(await queueMessage("p", "messages", { channel: "whatsapp", recipient: "+972502000001", body: "שלום" })).toBe("queued");
    setPaused("p", false, "טל");
    expect(conversationMode(conv)).toBe("ai");
    // A conversation a person took stays with them.
    db().prepare("UPDATE conversations SET mode = 'human' WHERE id = ?").run(conv);
    expect(conversationMode(conv)).toBe("human");
  });

  it("only the owner switches the team back on", async () => {
    const { createApp } = await import("./index");
    const server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect((await fetch(`${base}/api/pause`)).status).toBe(401);
    } finally {
      server.close();
    }
  });
});

describe("weekly summary", () => {
  it("counts last week and suggests one thing", () => {
    const w = weeklySummary("r", Date.now());
    expect(w.numbers).toHaveProperty("filled");
    // Recall is on at "r", so it suggests something else, or nothing.
    expect(w.tip?.key).not.toBe("weekly.tip.recall");
    saveBookingSettings("r", { ...getBookingSettings("r").settings, recall: false });
    db().prepare("UPDATE bookings SET starts_at = ? WHERE workspace_id = 'r' AND customer_name = 'רגילה'").run(Date.now() - 10 * 864e5);
    // Two regulars aren't enough to suggest it.
    expect(weeklySummary("r", Date.now()).tip?.key).not.toBe("weekly.tip.recall");
  });
});
