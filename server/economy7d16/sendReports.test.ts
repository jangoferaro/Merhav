/**
 * 7D.16 M1: the cost report (admin) and the studio's cost basis read the new columns: a measured picture is measured
 * even when its cost equals its estimate; a sent-unknown call resolved from usage data or a bill is measured, one
 * resolved by an admin stays an estimate; the six amounts appear apart. Old rows read as before.
 */
import { beforeAll, describe, expect, it } from "vitest";
const { openDb, setDb, db } = await import("../db");
const B = await import("../modules/economy/budget");
const { costReport, ledgerBasis } =
  await import("../modules/economy/costReport");
const C = await import("../../scripts/studio-lab/phase7d13/costBasis");

beforeAll(() => setDb(openDb(":memory:")));
const take = (w: string, kind: "llm" | "image", est: number) => {
  const r = B.reserve({ ws: w, kind, what: "x", estUsd: est });
  if (!r.ok) throw new Error(r.message);
  return r.id;
};
const month = new Date().toISOString().slice(0, 7);

describe("reports read what is known", () => {
  it("costReport: a measured picture equal to its estimate is measured; the breakdown is in the report", () => {
    const w = "rep1";
    B.settle(take(w, "image", 0.05), 0.05, "", {
      measured: true,
      sent: "completed",
    });
    B.settle(take(w, "image", 0.05), 0.05, "", {
      measured: false,
      sent: "completed",
    }); // no usage: the estimate
    B.holdUnknown(take(w, "llm", 0.3), "timeout");
    B.release(take(w, "llm", 0.2), "never connected", "not_sent");
    const r = costReport({ month, ws: w });
    expect(r.measuredUsd).toBe(0.05);
    expect(r.estimatedUsd).toBe(0.35);
    expect(r.sendStates.sentUnknown).toEqual({
      calls: 1,
      heldUsd: 0.3,
      resolved: 0,
      resolvedUsd: 0,
    });
    expect(r.sendStates.notSent).toEqual({ calls: 1, releasedUsd: 0.2 });
    expect(r.sendStates.verified.calls).toBe(0);
  });

  it("ledgerBasis: unknown resolved from usage or a bill is measured; by an admin it stays estimated; legacy rows unchanged", () => {
    expect(
      ledgerBasis({
        kind: "llm",
        state: "settled",
        note: "failed try (sent, state unknown): x | resolved: usage",
        est_usd: 1,
        cost_usd: 0.1,
        send_state: "unknown",
        resolution: "usage",
      }),
    ).toBe("measured");
    expect(
      ledgerBasis({
        kind: "llm",
        state: "settled",
        note: "failed try (sent, state unknown): x | resolved: bill",
        est_usd: 1,
        cost_usd: 0.1,
        send_state: "unknown",
        resolution: "provider_bill",
      }),
    ).toBe("measured");
    expect(
      ledgerBasis({
        kind: "llm",
        state: "settled",
        note: "failed try (sent, state unknown): x | resolved: admin",
        est_usd: 1,
        cost_usd: 0.1,
        send_state: "unknown",
        resolution: "admin",
      }),
    ).toBe("estimated");
    expect(
      ledgerBasis({
        kind: "image",
        state: "settled",
        note: "",
        est_usd: 0.05,
        cost_usd: 0.05,
        measured_usd: 0.05,
      }),
    ).toBe("measured");
    expect(
      ledgerBasis({
        kind: "image",
        state: "settled",
        note: "",
        est_usd: 0.05,
        cost_usd: 0.05,
      }),
    ).toBe("estimated");
  });

  it("costBasis (studio): each line carries its send state; an unknown resolved from usage is measured", () => {
    const w = "rep2";
    B.settle(take(w, "image", 0.05), 0.05, "", { measured: true });
    const u = take(w, "llm", 0.4);
    B.holdUnknown(u, "stream broke");
    B.resolveUnknown(u, { costUsd: 0.07, source: "usage", by: "reconcile" });
    B.holdUnknown(take(w, "llm", 0.2), "timeout");
    B.release(take(w, "llm", 0.1), "HTTP 529", "rejected");
    const c = C.classify(C.ledgerRows(db(), w), false);
    expect(c.lines.map((l) => [l.basis, l.sent])).toEqual([
      ["measured", "completed"],
      ["measured", "unknown"],
      ["worst_case_billed", "unknown"],
      ["released", "rejected"],
    ]);
    expect(c.measuredUsd).toBeCloseTo(0.12, 9);
    expect(c.estimatedUsd).toBeCloseTo(0.2, 9);
    expect(c.bySend).toEqual({ completed: 0.05, unknown: 0.27, rejected: 0 });
  });
});
