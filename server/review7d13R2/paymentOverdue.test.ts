/**
 * 7D.13-R2: a payment is overdue only once its due day has ended where the business is (Asia/Jerusalem,
 * Europe/Rome), never from 02:00/03:00 local on the due day itself; also on the day the clocks change.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const P = await import("../modules/payments");
const { zonedToUtc } = await import("../../shared/booking");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tool = (ws: string, name: string) => (buildTools(ws, ["read_data", "write_data"], "Agent", undefined, true) as unknown as Tool[]).find((t) => t.name === name)!;
const zone = { he1: "Asia/Jerusalem", it1: "Europe/Rome" } as const;
// The day summer time starts in each country (2027): the due day itself.
const dstDay = { he1: "2027-03-26", it1: "2027-03-28" } as const;
const nextDay = { he1: "2027-03-27", it1: "2027-03-29" } as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  for (const ws of ["he1", "it1"]) db().prepare("INSERT OR IGNORE INTO members (workspace_id, user_id, role) VALUES (?, 'u', 'owner')").run(ws);
});
afterAll(() => vi.useRealTimers());

const overdueAt = (ws: "he1" | "it1", date: string, time: string) => {
  vi.setSystemTime(new Date(zonedToUtc(date, time, zone[ws])));
  const s = P.periodSummary(ws, 0, Date.now() + 1);
  return Object.values(s.by_currency)[0]?.overdue ?? 0;
};

describe.each(["he1", "it1"] as const)("overdue after the due day ends (%s)", (ws) => {
  it("agent tool, due on the day summer time starts: not overdue during that day, overdue right after", async () => {
    vi.setSystemTime(new Date(zonedToUtc("2027-03-01", "10:00", zone[ws])));
    const out = await tool(ws, "create_payment_request").run({ customer_name: "Demo", amount: 300, due_date: dstDay[ws] });
    expect(out).toContain(`due ${dstDay[ws]}`);
    expect(overdueAt(ws, dstDay[ws], "03:30")).toBe(0);
    expect(overdueAt(ws, dstDay[ws], "12:00")).toBe(0);
    expect(overdueAt(ws, dstDay[ws], "23:59")).toBe(0);
    expect(overdueAt(ws, nextDay[ws], "00:01")).toBe(30000);
  });

  it("a due date that is not on the calendar is refused, nothing stored", async () => {
    const out = await tool(ws, "create_payment_request").run({ customer_name: "Demo", amount: 300, due_date: "2027-06-31" });
    expect(out).toContain("not a calendar date");
    expect(P.listRequests(ws)).toHaveLength(0);
  });

  it("a due date stored before the fix (UTC midnight) reads the same way", () => {
    vi.setSystemTime(new Date(zonedToUtc("2027-07-01", "10:00", zone[ws])));
    P.createRequest(ws, { customer_name: "Demo", amount: 100, due_at: Date.parse("2027-07-10T00:00:00Z") });
    expect(overdueAt(ws, "2027-07-10", "02:30")).toBe(0);
    expect(overdueAt(ws, "2027-07-10", "23:30")).toBe(0);
    expect(overdueAt(ws, "2027-07-11", "00:30")).toBe(10000);
  });

  it("the same request asked twice on one local day is one request, also across UTC midnight", () => {
    vi.setSystemTime(new Date(zonedToUtc("2027-07-01", "00:30", zone[ws]))); // still 30 June in UTC
    const a = P.createRequest(ws, { customer_name: "Demo", amount: 100, description: "x" });
    vi.setSystemTime(new Date(zonedToUtc("2027-07-01", "23:30", zone[ws])));
    const b = P.createRequest(ws, { customer_name: "Demo", amount: 100, description: "x" });
    expect(b.created).toBe(false);
    expect(b.request.id).toBe(a.request.id);
  });
});
