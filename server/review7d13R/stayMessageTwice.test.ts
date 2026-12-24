/**
 * 7D.13-R: a stay's review request (or reminder) is prepared once, also when it is asked twice at the
 * same moment (two roles, a retried tool call): never two waiting messages the owner could approve.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const lodging = await import("../modules/lodging");

const outbox = (ws: string) => db().prepare("SELECT ref, status FROM outbox WHERE workspace_id = ? AND status != 'discarded'").all(ws) as { ref: string; status: string }[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
});
afterAll(() => vi.useRealTimers());

describe.each([
  ["he1", "+972521110001"],
  ["it1", "+393331110001"],
])("stay messages asked twice at once (%s)", (ws, phone) => {
  const stay = (check_in: string, check_out: string) => {
    lodging.saveUnit(ws, { name: "Unit A", max_adults: 2 });
    return lodging.createStay(ws, { unit: "Unit A", guest_name: "Guest", phone, adults: 2, check_in, check_out, source: "manual" });
  };

  it("review request: two at once make one", async () => {
    db().prepare("UPDATE workspaces SET profile = json_set(profile, '$.reviewLink', 'https://g.page/r/demo') WHERE id = ?").run(ws);
    const s = stay("2027-05-27", "2027-05-30");
    const r = await Promise.all([lodging.prepareStayMessage(ws, { stay_id: s.id, kind: "review" }), lodging.prepareStayMessage(ws, { stay_id: s.id, kind: "review" })]);
    expect(outbox(ws)).toHaveLength(1);
    expect(r.filter((x) => x.startsWith("Prepared"))).toHaveLength(1);
    expect(r.filter((x) => x.startsWith("Already prepared"))).toHaveLength(1);
  });

  it("pre-arrival reminder: three at once make one", async () => {
    const s = stay("2027-06-03", "2027-06-05");
    const r = await Promise.all([1, 2, 3].map(() => lodging.prepareStayMessage(ws, { stay_id: s.id, kind: "reminder" })));
    expect(outbox(ws)).toHaveLength(1);
    expect(r.filter((x) => x.startsWith("Prepared"))).toHaveLength(1);
  });
});
