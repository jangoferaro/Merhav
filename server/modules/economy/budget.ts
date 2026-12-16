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
        .prepare("INSERT INTO budget_ledger (id, key, workspace_id, task, piece, campaign, kind, what, model, est_usd, state, month, day, at, agent_id) VALUES (?,?,?,?,?,?,?,?,?,?,'reserved',?,?,?,?)")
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

/** The call happened: write what it really cost (a failed try that was billed too). */
export function settle(id: string, costUsd: number, note = "") {
  db().prepare("UPDATE budget_ledger SET state = 'settled', cost_usd = ?, note = ?, settled_at = ? WHERE id = ? AND state = 'reserved'").run(round(Math.max(0, costUsd)), note.slice(0, 200), now(), id);
}

/** The call never cost anything (refused before it ran, connection never made). */
export function release(id: string, note = "") {
  db().prepare("UPDATE budget_ledger SET state = 'released', cost_usd = 0, note = ?, settled_at = ? WHERE id = ? AND state = 'reserved'").run(note.slice(0, 200), now(), id);
}

/** Reservations left open (a crash between call and settle) are settled at their worst case. */
export function expireStale(maxAgeMs = 30 * 60_000): number {
  const r = db().prepare("UPDATE budget_ledger SET state = 'settled', cost_usd = est_usd, note = 'open after a crash: counted at its worst case', settled_at = ? WHERE state = 'reserved' AND at < ?").run(now(), now() - maxAgeMs);
  return Number(r.changes);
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
