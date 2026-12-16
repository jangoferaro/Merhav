/**
 * 7D.13-R: "this month" and the summary's dates are the business's own calendar (Asia/Jerusalem for he,
 * Europe/Rome for it), not UTC: a payment received at 01:00 local on the 1st belongs to the new month.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const P = await import("../modules/payments");
const { zonedToUtc } = await import("../../shared/booking");

type Tool = { name: string; run: (x: object) => Promise<string> };
const summaryTool = (ws: string) => (buildTools(ws, ["read_data"], "Agent", undefined, true) as unknown as Tool[]).find((t) => t.name === "payments_summary")!;
const zone = { he1: "Asia/Jerusalem", it1: "Europe/Rome" } as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  for (const ws of ["he1", "it1"]) db().prepare("INSERT OR IGNORE INTO members (workspace_id, user_id, role) VALUES (?, 'u', 'owner')").run(ws);
});
afterAll(() => vi.useRealTimers());

describe.each(["he1", "it1"] as const)("payments month in the business's time zone (%s)", (ws) => {
  // 01:00 local on 1 July (summer time): still 30 June in UTC.
  const julyFirst1am = () => zonedToUtc("2027-07-01", "01:00", zone[ws]);

  it("monthRange: the local month, also on its first night", () => {
    const at = julyFirst1am();
    expect(new Date(at).getUTCMonth()).toBe(5); // June in UTC
    const r = P.monthRange(ws, at);
    expect(r.from).toBe(zonedToUtc("2027-07-01", "00:00", zone[ws]));
    expect(r.to).toBe(zonedToUtc("2027-08-01", "00:00", zone[ws]));
    // Across the winter-time change (October -> November): still local midnights.
    const oct = P.monthRange(ws, zonedToUtc("2027-10-31", "23:30", zone[ws]));
    expect(oct.from).toBe(zonedToUtc("2027-10-01", "00:00", zone[ws]));
    expect(oct.to).toBe(zonedToUtc("2027-11-01", "00:00", zone[ws]));
  });

  it("payments_summary: a payment at 01:00 local on the 1st counts in the new month, by default and by dates", async () => {
    vi.setSystemTime(new Date(julyFirst1am()));
    const id = P.createRequest(ws, { customer_name: "Demo", amount: 100 }).request.id;
    P.recordOwnerPayment(ws, id, { amount: 100, occurred_at: julyFirst1am() });
    const byDefault = await summaryTool(ws).run({});
    expect(byDefault).toContain("Period 2027-07-01 – 2027-08-01");
    expect(byDefault).toMatch(/collected [^·]*100/);
    const june = await summaryTool(ws).run({ from: "2027-06-01", to: "2027-07-01" });
    expect(june).toContain("no money recorded");
    const july = await summaryTool(ws).run({ from: "2027-07-01", to: "2027-08-01" });
    expect(july).toMatch(/collected [^·]*100/);
  });
});
