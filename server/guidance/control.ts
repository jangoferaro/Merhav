/**
 * 7D.15 K1: switching the professional-guidance layer, and recording what it did.
 *
 * Modes: off (default) / shadow (selects and records rule ids; the request to the model is unchanged) / apply (the
 * advice is added). The system switch is the env PROFESSIONAL_GUIDANCE=off|shadow|apply (anything else = off). It is
 * the ceiling: nothing can be more on than it. Below it, rows of guidance_settings narrow (or, up to the ceiling,
 * set) the mode, the most specific first:
 *   task (a product situation id) > agent (agent id) > agent kind (catalog key) > business ('*')
 *   > the same four system-wide (workspace '') > PROFESSIONAL_GUIDANCE_DEFAULT (or the switch itself).
 * So PROFESSIONAL_GUIDANCE=apply alone applies the layer everywhere it is mapped (blind-test contract, track K3);
 * PROFESSIONAL_GUIDANCE=apply + PROFESSIONAL_GUIDANCE_DEFAULT=off + a business row 'apply' is a one-business pilot;
 * a 'rule' row with mode off switches one rule off for a business, or retires it system-wide (workspace '').
 * With the switch off nothing is read or written: no table is touched.
 *
 * The record (guidance_log) holds only ids: business, agent kind, channel, situation, source version, mode, chosen
 * rule ids, characters added, the budget scope task (joins the usage / budget ledger for cost) and the turn's time.
 * No customer content, no text of the advice.
 *
 * 7D.17 N6, three things kept apart for every record (a turn's guide, or a tool-result note):
 *  - rule_ids:  the rules SELECTED in code;
 *  - sent_ids:  the rules whose text was actually SENT to the model ([] in shadow, or when nothing was added). A turn
 *               record covers every model call of that turn (the same system text in each); a tool record covers the
 *               calls after that tool's result;
 *  - evidence:  what can be shown about their APPLICATION in the output. 'unknown' by default for anything sent,
 *               'not_sent' when nothing was sent. Receiving a rule is never evidence of using it: only a reviewer's
 *               finding with a named basis may set 'observed' / 'not_observed' (recordEvidence), never the model.
 */
import { db } from "../db";
import type { Mode } from "./select";

const ORDER: Record<Mode, number> = { off: 0, shadow: 1, apply: 2 };
const asMode = (v: unknown): Mode | null => (v === "off" || v === "shadow" || v === "apply" ? v : null);

/** The system switch. Read on every call (no restart needed to switch off). */
export const systemMode = (): Mode => asMode(process.env.PROFESSIONAL_GUIDANCE?.trim()) ?? "off";
export const guidanceOff = () => systemMode() === "off";

let ready = false;
export function ensureGuidanceTables() {
  if (ready) return;
  db().exec(`CREATE TABLE IF NOT EXISTS guidance_settings (
    workspace_id TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('business','agent','task','rule')),
    key TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('off','shadow','apply')),
    set_by TEXT NOT NULL DEFAULT '',
    set_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, scope, key)
  );
  CREATE TABLE IF NOT EXISTS guidance_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    agent_key TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL DEFAULT '',
    depth INTEGER NOT NULL DEFAULT 0,
    via TEXT NOT NULL,
    situation TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    version TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    rule_ids TEXT NOT NULL DEFAULT '[]',
    chars INTEGER NOT NULL DEFAULT 0,
    scope_task TEXT NOT NULL DEFAULT '',
    ms INTEGER,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS guidance_log_ws ON guidance_log(workspace_id, at);`);
  // 7D.17 N6: selected vs sent vs evidence of application (added to a table that already exists, too).
  const cols = new Set((db().prepare("PRAGMA table_info(guidance_log)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("sent_ids")) db().exec("ALTER TABLE guidance_log ADD COLUMN sent_ids TEXT NOT NULL DEFAULT '[]'");
  if (!cols.has("evidence")) db().exec("ALTER TABLE guidance_log ADD COLUMN evidence TEXT NOT NULL DEFAULT 'unknown'");
  if (!cols.has("evidence_basis")) db().exec("ALTER TABLE guidance_log ADD COLUMN evidence_basis TEXT NOT NULL DEFAULT ''");
  ready = true;
}
/** Tests: a new in-memory database. */
export const resetGuidanceTables = () => (ready = false);

export function setGuidance(workspaceId: string, scope: "business" | "agent" | "task" | "rule", key: string, mode: Mode, by: string) {
  if (!asMode(mode)) throw new Error("mode must be off, shadow or apply");
  if (scope === "rule" && mode !== "off") throw new Error("a rule row can only switch a rule off");
  ensureGuidanceTables();
  db()
    .prepare("INSERT INTO guidance_settings (workspace_id, scope, key, mode, set_by, set_at) VALUES (?,?,?,?,?,?) ON CONFLICT(workspace_id, scope, key) DO UPDATE SET mode = excluded.mode, set_by = excluded.set_by, set_at = excluded.set_at")
    .run(workspaceId, scope, key, mode, by, Date.now());
}
export function clearGuidance(workspaceId: string, scope: string, key: string) {
  ensureGuidanceTables();
  db().prepare("DELETE FROM guidance_settings WHERE workspace_id = ? AND scope = ? AND key = ?").run(workspaceId, scope, key);
}

/** The effective mode for this business, agent and situation. */
export function effectiveMode(ws: string, agent: { id: string; catalog_key?: string | null }, situation: string | null): Mode {
  const ceiling = systemMode();
  if (ceiling === "off") return "off";
  ensureGuidanceTables();
  const get = (w: string, scope: string, key: string) =>
    asMode((db().prepare("SELECT mode FROM guidance_settings WHERE workspace_id = ? AND scope = ? AND key = ?").get(w, scope, key) as { mode: string } | undefined)?.mode);
  const chain: [string, string][] = [
    ["task", situation ?? ""],
    ["agent", agent.id],
    ["agent", agent.catalog_key ?? ""],
    ["business", "*"],
  ];
  let chosen: Mode | null = null;
  for (const w of [ws, ""]) {
    for (const [scope, key] of chain) {
      if (!key) continue;
      chosen = get(w, scope, key);
      if (chosen) break;
    }
    if (chosen) break;
  }
  chosen ??= asMode(process.env.PROFESSIONAL_GUIDANCE_DEFAULT?.trim()) ?? ceiling;
  return ORDER[chosen] <= ORDER[ceiling] ? chosen : ceiling;
}

/** Rules switched off for this business, or retired system-wide. */
export function disabledRules(ws: string): Set<string> {
  ensureGuidanceTables();
  const rows = db().prepare("SELECT key FROM guidance_settings WHERE scope = 'rule' AND mode = 'off' AND workspace_id IN (?, '')").all(ws) as { key: string }[];
  return new Set(rows.map((r) => r.key));
}

export type LogInput = {
  ws: string; agentKey: string; channel: string; depth: number; via: "turn" | "tool"; situation: string; state: string; version: string; mode: Mode; reason: string;
  /** Selected in code. */
  ids: string[];
  /** Sent to the model (7D.17). Defaults to none: a caller must say what it actually added. */
  sent?: string[];
  chars: number; scopeTask: string;
};
export type Evidence = "unknown" | "not_sent" | "observed" | "not_observed";
export function logGuidance(e: LogInput): number {
  ensureGuidanceTables();
  const sent = e.sent ?? [];
  const r = db()
    .prepare("INSERT INTO guidance_log (workspace_id, agent_key, channel, depth, via, situation, state, version, mode, reason, rule_ids, sent_ids, evidence, chars, scope_task, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(e.ws, e.agentKey, e.channel, e.depth, e.via, e.situation, e.state, e.version, e.mode, e.reason, JSON.stringify(e.ids), JSON.stringify(sent), sent.length ? "unknown" : "not_sent", e.chars, e.scopeTask, Date.now());
  return Number(r.lastInsertRowid);
}
/**
 * 7D.17 N6: a reviewer's finding about whether the rules SENT on a record were applied in the output. Needs a named
 * basis (e.g. a judgement file and case id); refused for a record that sent nothing, and 'not_sent' is never set by hand.
 */
export function recordEvidence(id: number, evidence: Exclude<Evidence, "not_sent">, basis: string) {
  if (!["unknown", "observed", "not_observed"].includes(evidence)) throw new Error("evidence must be unknown, observed or not_observed");
  if (evidence !== "unknown" && !basis.trim()) throw new Error("a finding about application needs a named basis (who reviewed what)");
  ensureGuidanceTables();
  const row = db().prepare("SELECT sent_ids FROM guidance_log WHERE id = ?").get(id) as { sent_ids: string } | undefined;
  if (!row) throw new Error("no such guidance record");
  if (!(JSON.parse(row.sent_ids) as string[]).length) throw new Error("nothing was sent on this record: there is nothing to have applied");
  db().prepare("UPDATE guidance_log SET evidence = ?, evidence_basis = ? WHERE id = ?").run(evidence, basis.trim(), id);
}
export function logTime(id: number, ms: number) {
  db().prepare("UPDATE guidance_log SET ms = ? WHERE id = ?").run(Math.round(ms), id);
}

/**
 * Compare how the layer did, by source version, mode and situation: turns, rules chosen, characters added, average
 * time, and the cost the product already measured for those turns (usage rows of the same budget scope task).
 */
export function compareGuidance(opts: { workspaceId?: string; since?: number } = {}) {
  ensureGuidanceTables();
  const since = opts.since ?? 0;
  const rows = db()
    .prepare(
      `SELECT version, mode, situation, count(*) AS turns, avg(chars) AS chars, avg(ms) AS ms, group_concat(DISTINCT scope_task) AS tasks
       FROM guidance_log WHERE via = 'turn' AND at >= ? ${opts.workspaceId ? "AND workspace_id = ?" : ""} GROUP BY version, mode, situation ORDER BY version, mode, situation`
    )
    .all(...(opts.workspaceId ? [since, opts.workspaceId] : [since])) as { version: string; mode: string; situation: string; turns: number; chars: number; ms: number | null; tasks: string | null }[];
  const hasUsageTask = (db().prepare("PRAGMA table_info(usage)").all() as { name: string }[]).some((c) => c.name === "task");
  return rows.map((r) => {
    const tasks = (r.tasks ?? "").split(",").filter(Boolean);
    let cost: number | null = null;
    if (hasUsageTask && tasks.length) {
      const q = db().prepare(`SELECT sum(cost_usd) AS c FROM usage WHERE task IN (${tasks.map(() => "?").join(",")})`);
      try {
        cost = (q.get(...tasks) as { c: number | null }).c;
      } catch {
        cost = null;
      }
    }
    return { version: r.version, mode: r.mode, situation: r.situation, turns: r.turns, avgChars: Math.round(r.chars ?? 0), avgMs: r.ms === null ? null : Math.round(r.ms), costUsd: cost, costPerTurn: cost === null ? null : cost / r.turns };
  });
}
