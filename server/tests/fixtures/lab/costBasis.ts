/**
 * 7D.13: say how each dollar in a studio run was known. The pipeline's costUsd adds every ledger row the same way,
 * but the rows differ:
 *
 *   measured            the provider reported its token use and the row was priced from it (official price table)
 *   price_table_only    the picture service reported no usage: the row was priced at the estimate
 *   worst_case_billed   a failed try that may have been billed: counted at its worst case
 *   worst_case_crash    a reservation left open by a crash, closed at its worst case
 *   open_reservation    still open: counted at its worst case until it settles
 *   simulated           the run was dry (scripted model, fake picture service): nothing was paid
 *
 * Only "measured" is a real cost. Everything else is an estimate and must be reported as one.
 *
 * 7D.16 M1: rows written since then also say what happened to the call (send_state, server/modules/economy/budget.ts):
 * worst_case_billed is a call "sent, state unknown"; a released row is not_sent or rejected (each line's `sent`);
 * an unknown resolved from usage data or a provider bill is measured; a picture with measured_usd is measured even
 * when it equals its estimate. Old rows (send_state '') are read exactly as before.
 * Reads the budget_ledger table; never changes it.
 */
import type { DatabaseSync } from "node:sqlite";

export type Basis = "measured" | "price_table_only" | "worst_case_billed" | "worst_case_crash" | "open_reservation" | "released" | "simulated";
export type LedgerRow = { kind: string; what: string; model: string; est_usd: number; cost_usd: number | null; state: string; note: string; send_state?: string; measured_usd?: number | null; resolution?: string };
export type Classified = LedgerRow & { basis: Basis; usd: number; sent: string };

export function basisOf(r: LedgerRow, dry: boolean): Basis {
  if (r.state === "released") return "released";
  if (dry) return "simulated";
  if (r.state === "reserved") return "open_reservation";
  if (r.send_state === "unknown" && (r.resolution === "usage" || r.resolution === "provider_bill")) return "measured";
  if (/^open after a crash/.test(r.note)) return "worst_case_crash";
  if (/^failed try/.test(r.note)) return "worst_case_billed";
  if (r.kind === "image" && r.measured_usd !== undefined && r.measured_usd !== null) return "measured";
  // A picture whose service gave no usage is settled at exactly its estimate (provider.ts actualCost fallback).
  if (r.kind === "image" && r.cost_usd !== null && Math.abs(r.cost_usd - r.est_usd) < 1e-9) return "price_table_only";
  return "measured";
}

const usdOf = (r: LedgerRow) => (r.state === "settled" ? (r.cost_usd ?? 0) : r.state === "reserved" ? r.est_usd : 0);
const round = (x: number) => Math.round(x * 1e6) / 1e6;

export function classify(rows: LedgerRow[], dry: boolean) {
  const lines: Classified[] = rows.map((r) => ({ ...r, basis: basisOf(r, dry), usd: round(usdOf(r)), sent: r.send_state || (r.state === "reserved" ? "pending" : "legacy") }));
  const by: Partial<Record<Basis, number>> = {};
  for (const l of lines) by[l.basis] = round((by[l.basis] ?? 0) + l.usd);
  // 7D.16 M1: the same dollars by what happened to the call (completed, unknown, not_sent, rejected, pending, legacy).
  const bySend: Record<string, number> = {};
  for (const l of lines) bySend[l.sent] = round((bySend[l.sent] ?? 0) + l.usd);
  const total = round(lines.reduce((s, l) => s + l.usd, 0));
  const measured = by.measured ?? 0;
  return {
    lines,
    byBasis: by,
    bySend,
    totalUsd: total,
    measuredUsd: measured,
    estimatedUsd: round(total - measured),
    /** One line for a report: never calls an estimate a measurement. */
    label: dry ? `simulated: $${total.toFixed(4)} (nothing was paid)` : total === 0 ? "nothing billed: $0" : measured === total ? `measured: $${total.toFixed(4)}` : `measured $${measured.toFixed(4)} + estimated $${round(total - measured).toFixed(4)} = $${total.toFixed(4)}`,
  };
}

export function ledgerRows(d: DatabaseSync, ws?: string): LedgerRow[] {
  // A ledger from before 7D.16 has no send-state columns: read as before.
  const has = (d.prepare("PRAGMA table_info(budget_ledger)").all() as { name: string }[]).some((c) => c.name === "send_state");
  const extra = has ? ", send_state, measured_usd, resolution" : "";
  const q = `SELECT kind, what, model, est_usd, cost_usd, state, note${extra} FROM budget_ledger ${ws ? "WHERE workspace_id = ?" : ""} ORDER BY at`;
  return (ws ? d.prepare(q).all(ws) : d.prepare(q).all()) as LedgerRow[];
}
