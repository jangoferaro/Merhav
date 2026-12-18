/**
 * 7D.4 budget control. Every paid call (a model turn, a critic, a picture) reserves its worst-case
 * cost before it goes out and settles at the real cost after. A reservation is refused when it would
 * take any of these over its cap:
 *
 *   call            one call's worst case
 *   task            one agent turn / job (all its calls)
 *   piece           one design piece (all rounds, critiques, pictures, failed tries)
 *   campaign        one campaign (all its pieces)
 *   business_month  one business, this calendar month (UTC)
 *   system_day      all businesses, today (UTC): a burst guard
 *   system_month    all businesses, this month
 *
 * Races: the check and the insert run in one IMMEDIATE transaction, so parallel calls (in this process
 * or another server on the same database) cannot both pass a cap that only one fits under; open
 * reservations count at their worst case until settled. Retries: a reservation has a key; reserving
 * the same key again returns the same row instead of counting twice. A failed try that cost money is
 * settled at what it cost; one that cost nothing is released. A reservation left open (a crash) keeps
 * counting at its worst case, and expireStale() settles it at that amount: never lost, never free.
 * A level with no cap set is recorded but not enforced.
 *
 * 7D.16 M1: each row also says what is known about the money, apart (columns added by db.ts, additive):
 *   reservation (temporary)  state 'reserved': est_usd is held while the call runs
 *   expected cost            est_usd: the worst case calculated before the call (kept on every row)
 *   not sent                 send_state 'not_sent': released, $0 (sendState.ts says how this is known)
 *   rejected                 send_state 'rejected': sent, answered with an HTTP error, nothing generated: released, $0
 *   sent, state unknown      send_state 'unknown': settled at est_usd (conservative), partial_usd = usage seen before the
 *                            break (a lower bound) when there is any; resolveUnknown() closes it (resolution, resolved_by)
 *   measured                 measured_usd: priced from the usage the response reported (send_state 'completed')
 *   final verified           verified_usd: from a provider bill. No such source is connected today: always empty
 * Old rows (send_state '') keep their meaning; ledgerBreakdown() reports them as legacy.
 * The caps still read state and cost_usd only: an unknown row counts at its worst case, as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { db, newId, now, tx } from "../../db";
import { currentMeter } from "./metering";

export const LEVELS = ["call", "task", "piece", "campaign", "business_month", "system_day", "system_month"] as const;
export type Level = (typeof LEVELS)[number];
export type Scope = { task?: string; piece?: string; campaign?: string };

/** Who the money is for: set around a turn, a piece or a campaign; nested scopes add to the outer one. */
export const budgetScope = new AsyncLocalStorage<Scope>();
export function withBudgetScope<T>(s: Scope, fn: () => T): T {
  return budgetScope.run({ ...(budgetScope.getStore() ?? {}), ...Object.fromEntries(Object.entries(s).filter(([, v]) => v)) }, fn);
}
export const currentScope = (): Scope => budgetScope.getStore() ?? {};

/** Defaults until a cap is set in the table: guards against a runaway loop, not a pricing policy. */
const ENV_CAP: Record<Level, string> = {
  call: "BUDGET_CALL_USD",
  task: "BUDGET_TASK_USD",
  piece: "BUDGET_PIECE_USD",
  campaign: "BUDGET_CAMPAIGN_USD",
  business_month: "BUDGET_BUSINESS_MONTH_USD",
  system_day: "BUDGET_SYSTEM_DAY_USD",
  system_month: "BUDGET_SYSTEM_MONTH_USD",
};
const DEFAULT_CAP: Partial<Record<Level, number>> = { call: 3, task: 6, piece: 3 };

const day = (t = now()) => new Date(t).toISOString().slice(0, 10);
const month = (t = now()) => new Date(t).toISOString().slice(0, 7);
const round = (x: number) => Math.round(x * 1e6) / 1e6;

/** Set a cap. scope is the id at that level (business id, campaign id, ...) or "*" for every one. */
export function setCap(level: Level, scope: string, usd: number | null, by = "") {
  if (usd === null) {
    db().prepare("DELETE FROM budget_caps WHERE level = ? AND scope = ?").run(level, scope);
    return;
  }
  if (!(usd >= 0) || usd > 1e6) throw new Error("cap out of range");
  db().prepare("INSERT INTO budget_caps (level, scope, usd, set_by, at) VALUES (?,?,?,?,?) ON CONFLICT(level, scope) DO UPDATE SET usd = excluded.usd, set_by = excluded.set_by, at = excluded.at").run(level, scope, usd, by, now());
}

export function capFor(level: Level, scope: string): number | null {
  const row = (db().prepare("SELECT usd FROM budget_caps WHERE level = ? AND scope IN (?, '*') ORDER BY scope = '*' LIMIT 1").get(level, scope) as { usd: number } | undefined) ?? null;
  if (row) return row.usd;
  const env = Number(process.env[ENV_CAP[level]]);
  if (process.env[ENV_CAP[level]] && Number.isFinite(env) && env >= 0) return env;
  return DEFAULT_CAP[level] ?? null;
}

const USED = "SUM(CASE state WHEN 'settled' THEN cost_usd WHEN 'reserved' THEN est_usd ELSE 0 END)";
const WHERE: Record<Exclude<Level, "call">, string> = {
  task: "task = ? AND task != ''",
  piece: "workspace_id = ? AND piece = ? AND piece != ''",
  campaign: "workspace_id = ? AND campaign = ? AND campaign != ''",
  business_month: "workspace_id = ? AND month = ?",
  system_day: "day = ?",
  system_month: "month = ?",
};

/** Money spent or held at one level (settled at cost + open reservations at their worst case). */
export function used(level: Exclude<Level, "call">, ws: string, scope: Scope = {}, at = now()): number {
  const args: Record<Exclude<Level, "call">, (string | undefined)[]> = {
    task: [scope.task],
    piece: [ws, scope.piece],
    campaign: [ws, scope.campaign],
    business_month: [ws, month(at)],
    system_day: [day(at)],
    system_month: [month(at)],
  };
  const a = args[level];
  if (a.some((x) => x === undefined || x === "")) return 0;
  const r = db().prepare(`SELECT ${USED} AS u FROM budget_ledger WHERE ${WHERE[level]}`).get(...(a as string[])) as { u: number | null };
  return round(r.u ?? 0);
}

const scopeId = (level: Level, ws: string, s: Scope): string | undefined =>
  level === "task" ? s.task : level === "piece" ? s.piece : level === "campaign" ? s.campaign : level === "business_month" ? ws : "*";

export type Denied = { ok: false; level: Level; capUsd: number; usedUsd: number; needUsd: number; message: string };
export type Reserved = { ok: true; id: string; reused: boolean };

export function reserve(r: { ws: string; kind: "llm" | "image" | "other"; what: string; model?: string; estUsd: number; key?: string; scope?: Scope }): Reserved | Denied {
  const scope = { ...currentScope(), ...(r.scope ?? {}) };
  const est = round(Math.max(0, r.estUsd));
  const key = r.key ?? newId();
  return tx(
    db(),
    (): Reserved | Denied => {
      const had = db().prepare("SELECT id, state FROM budget_ledger WHERE key = ?").get(key) as { id: string; state: string } | undefined;
      if (had) return { ok: true, id: had.id, reused: true };
      for (const level of LEVELS) {
        const sid = scopeId(level, r.ws, scope);
        if (!sid) continue;
        const cap = capFor(level, sid);
        if (cap === null) continue;
        const u = level === "call" ? 0 : used(level, r.ws, scope);
        if (u + est > cap + 1e-9)
          return { ok: false, level, capUsd: cap, usedUsd: u, needUsd: est, message: `budget ${level} cap $${cap.toFixed(2)}: $${u.toFixed(4)} used or held, this call needs up to $${est.toFixed(4)}` };
      }
      const id = newId();
      db()
        // 7D.13 E: the agent the money is for (metering scope; recorded only, never a cap level).
        .prepare("INSERT INTO budget_ledger (id, key, workspace_id, task, piece, campaign, kind, what, model, est_usd, state, month, day, at, agent_id, send_state) VALUES (?,?,?,?,?,?,?,?,?,?,'reserved',?,?,?,?,'pending')")
        .run(id, key, r.ws, scope.task ?? "", scope.piece ?? "", scope.campaign ?? "", r.kind, r.what.slice(0, 200), r.model ?? "", est, month(), day(), now(), currentMeter().agentId ?? "");
      return { ok: true, id, reused: false };
    },
    "IMMEDIATE"
  );
}

/**
 * 7D.5: what the tightest level still allows a business right now (in the current scope), and which level that
 * is; null when no level has a cap. The per-call cap counts as a whole remaining amount.
 */
export function headroom(ws: string, scope: Scope = {}): { usd: number; level: Level } | null {
  const s = { ...currentScope(), ...scope };
  let best: { usd: number; level: Level } | null = null;
  for (const level of LEVELS) {
    const sid = scopeId(level, ws, s);
    if (!sid) continue;
    const cap = capFor(level, sid);
    if (cap === null) continue;
    const left = round(cap - (level === "call" ? 0 : used(level, ws, s)));
    if (!best || left < best.usd) best = { usd: Math.max(0, left), level };
  }
  return best;
}

/**
 * The call happened: write what it cost. o.measured: the amount is priced from usage the provider reported (else it
 * is an estimate, e.g. a picture whose service gave no usage). o.partialUsd: usage seen before a break (unknown rows).
 */
export function settle(id: string, costUsd: number, note = "", o: { measured?: boolean; sent?: "completed" | "unknown"; partialUsd?: number } = {}) {
  const c = round(Math.max(0, costUsd));
  const sent = o.sent ?? (/^failed try/.test(note) ? "unknown" : "completed");
  db()
    .prepare("UPDATE budget_ledger SET state = 'settled', cost_usd = ?, note = ?, settled_at = ?, send_state = ?, measured_usd = ?, partial_usd = ? WHERE id = ? AND state = 'reserved'")
    .run(c, note.slice(0, 200), now(), sent, o.measured ? c : null, o.partialUsd === undefined ? null : round(o.partialUsd), id);
}

/** The call cost nothing: never sent (the default), or answered with an error before anything was generated. */
export function release(id: string, note = "", why: "not_sent" | "rejected" = "not_sent") {
  db().prepare("UPDATE budget_ledger SET state = 'released', cost_usd = 0, note = ?, settled_at = ?, send_state = ? WHERE id = ? AND state = 'reserved'").run(note.slice(0, 200), now(), why, id);
}

/** Sent, state unknown: the worst case stays counted (conservative) until resolveUnknown(). */
export function holdUnknown(id: string, why: string, partialUsd?: number) {
  const r = db().prepare("SELECT est_usd FROM budget_ledger WHERE id = ?").get(id) as { est_usd: number } | undefined;
  if (r) settle(id, r.est_usd, `failed try (sent, state unknown): ${why}`, { sent: "unknown", partialUsd });
}

/** Reservations left open (a crash between call and settle) are settled at their worst case: sent, state unknown. */
export function expireStale(maxAgeMs = 30 * 60_000): number {
  const r = db()
    .prepare("UPDATE budget_ledger SET state = 'settled', cost_usd = est_usd, note = 'open after a crash: counted at its worst case', settled_at = ?, send_state = 'unknown' WHERE state = 'reserved' AND at < ?")
    .run(now(), now() - maxAgeMs);
  return Number(r.changes);
}

export type UnknownCall = { id: string; workspace_id: string; kind: string; what: string; model: string; est_usd: number; partial_usd: number | null; note: string; at: number };
/** Calls sent with an unknown outcome and not yet resolved: the reconciliation list (admin). */
export function unknownCalls(ws?: string): UnknownCall[] {
  return db()
    .prepare(`SELECT id, workspace_id, kind, what, model, est_usd, partial_usd, note, at FROM budget_ledger WHERE send_state = 'unknown' AND resolved_at IS NULL ${ws ? "AND workspace_id = ?" : ""} ORDER BY at`)
    .all(...(ws ? [ws] : [])) as UnknownCall[];
}

/**
 * Close a sent-unknown call with what is now known: usage data that arrived later ("usage"), a provider bill
 * ("provider_bill", also the verified amount) or an admin's decision ("admin"). The row keeps send_state 'unknown'
 * (its history) and records the resolution; the caps then count the resolved amount.
 */
export function resolveUnknown(id: string, r: { costUsd: number; source: "usage" | "provider_bill" | "admin"; by: string; note?: string }) {
  const c = round(Math.max(0, r.costUsd));
  const res = db()
    .prepare(
      "UPDATE budget_ledger SET cost_usd = ?, measured_usd = CASE WHEN ? = 'usage' THEN ? ELSE measured_usd END, verified_usd = CASE WHEN ? = 'provider_bill' THEN ? ELSE verified_usd END, verified_source = CASE WHEN ? = 'provider_bill' THEN ? ELSE verified_source END, resolution = ?, resolved_by = ?, resolved_at = ?, note = substr(note || ' | resolved: ' || ?, 1, 300) WHERE id = ? AND send_state = 'unknown' AND resolved_at IS NULL AND state = 'settled'"
    )
    .run(c, r.source, c, r.source, c, r.source, (r.note ?? "provider bill").slice(0, 120), r.source, r.by.slice(0, 120), now(), (r.note ?? r.source).slice(0, 80), id);
  if (!Number(res.changes)) throw new Error(`${id} is not an open unknown call`);
}

/** The final verified amount, when a provider bill gives one (no source is connected today). It becomes the cost. */
export function recordVerified(id: string, usd: number, source: string) {
  db().prepare("UPDATE budget_ledger SET verified_usd = ?, verified_source = ?, cost_usd = ? WHERE id = ? AND state = 'settled'").run(round(usd), source.slice(0, 120), round(usd), id);
}

/** The six amounts of the owner's list, apart, plus legacy rows (before 7D.16). Reads only. */
export function ledgerBreakdown(o: { ws?: string; month?: string } = {}) {
  const where = [o.ws ? "workspace_id = ?" : "", o.month ? "month = ?" : ""].filter(Boolean).join(" AND ");
  const args = [o.ws, o.month].filter((x): x is string => Boolean(x));
  const q = (cols: string, cond: string) => db().prepare(`SELECT ${cols} FROM budget_ledger WHERE ${[where, cond].filter(Boolean).join(" AND ") || "1"}`).get(...args) as Record<string, number | null>;
  const n = (x: number | null | undefined) => round(Number(x ?? 0));
  const open = q("count(*) AS c, sum(est_usd) AS u", "state = 'reserved'");
  const all = q("count(*) AS c, sum(est_usd) AS u", "");
  const ns = q("count(*) AS c, sum(est_usd) AS u", "send_state = 'not_sent'");
  const rj = q("count(*) AS c, sum(est_usd) AS u", "send_state = 'rejected'");
  const un = q("count(*) AS c, sum(CASE WHEN resolved_at IS NULL THEN cost_usd ELSE 0 END) AS u, sum(resolved_at IS NOT NULL) AS r, sum(CASE WHEN resolved_at IS NOT NULL THEN cost_usd ELSE 0 END) AS ru", "send_state = 'unknown'");
  const me = q("count(*) AS c, sum(measured_usd) AS u", "measured_usd IS NOT NULL");
  const ve = q("count(*) AS c, sum(verified_usd) AS u", "verified_usd IS NOT NULL");
  const lg = q("count(*) AS c, sum(CASE WHEN note LIKE 'failed try%' OR note LIKE 'open after a crash%' THEN cost_usd ELSE 0 END) AS e, sum(CASE WHEN note LIKE 'failed try%' OR note LIKE 'open after a crash%' THEN 0 ELSE cost_usd END) AS s", "send_state = '' AND state != 'reserved'");
  const counted = q(`${USED} AS u`, "");
  return {
    reservedOpen: { calls: n(open.c), usd: n(open.u) },
    expected: { calls: n(all.c), usd: n(all.u) },
    notSent: { calls: n(ns.c), releasedUsd: n(ns.u) },
    rejected: { calls: n(rj.c), releasedUsd: n(rj.u) },
    sentUnknown: { calls: n(un.c), heldUsd: n(un.u), resolved: n(un.r), resolvedUsd: n(un.ru) },
    measured: { calls: n(me.c), usd: n(me.u) },
    verified: { calls: n(ve.c), usd: n(ve.u), source: n(ve.c) ? "provider bill" : "none: no provider billing data is connected" },
    legacy: { calls: n(lg.c), estimatedUsd: n(lg.e), settledUsd: n(lg.s) },
    /** What the caps count now: settled at cost (measured, held unknown, resolved) + open reservations at their worst case. */
    countedUsd: n(counted.u),
  };
}

/** What one piece, task or campaign cost, by kind: the unit-economics view of real spend. */
export function costOf(ws: string, by: { piece?: string; task?: string; campaign?: string }) {
  const [col, val] = by.piece ? ["piece", by.piece] : by.task ? ["task", by.task] : ["campaign", by.campaign ?? ""];
  const rows = db()
    .prepare(`SELECT kind, what, count(*) AS calls, ${USED} AS usd, SUM(state = 'reserved') AS open FROM budget_ledger WHERE workspace_id = ? AND ${col} = ? AND ${col} != '' GROUP BY kind, what ORDER BY usd DESC`)
    .all(ws, val) as { kind: string; what: string; calls: number; usd: number; open: number }[];
  return { lines: rows.map((r) => ({ ...r, usd: round(r.usd ?? 0) })), usd: round(rows.reduce((s, r) => s + (r.usd ?? 0), 0)) };
}

export class BudgetDenied extends Error {
  constructor(public denied: Denied) {
    super(denied.message);
  }
}
