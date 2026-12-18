/**
 * 7C: staged rollout of a release. Stages run in order:
 *   one test business → an internal group → a percentage → a market → a vertical → an agent kind → everyone eligible.
 * Each business is upgraded in its own transaction with a run id fixed per (rollout, business). Running a
 * stage again, or two rollouts at once, never upgrades a business twice or creates anything twice.
 * Pause takes effect between businesses; resume continues where it stopped; rollback undoes every business
 * the rollout upgraded (engine.rollbackUpgrade, which protects the owner's later changes).
 * Only a person starts a stage: nothing here is scheduled.
 */
import crypto from "node:crypto";
import { db, newId, now, tx } from "../db";
import { asLocale } from "../../shared/locale";
import { catalogEntry } from "./catalog";
import { identifyAgents } from "./identify";
import { applyUpgrade, rollbackUpgrade, type Release } from "./engine";
import { pendingMigrations } from "./migrations";

export type StageFilter =
  | { kind: "single"; workspaceId: string }
  | { kind: "group"; workspaceIds: string[] }
  | { kind: "percent"; percent: number }
  | { kind: "market"; locale: string }
  | { kind: "vertical"; vertical: string }
  | { kind: "agent"; key: string }
  | { kind: "all" };
export type Stage = { name: string; filter: StageFilter };
export type RolloutStatus = "ready" | "running" | "paused" | "done" | "rolled_back";

type RolloutRow = { id: string; release: string; stages: string; stage: number; status: RolloutStatus };

export function createRollout(release: Release, stages: Stage[]) {
  const id = `ro_${newId()}`;
  db().prepare("INSERT INTO rollouts (id, release, stages, stage, status, created_at, updated_at) VALUES (?,?,?,0,'ready',?,?)").run(id, JSON.stringify(release), JSON.stringify(stages), now(), now());
  return id;
}

export function getRollout(id: string) {
  const r = db().prepare("SELECT * FROM rollouts WHERE id = ?").get(id) as RolloutRow | undefined;
  if (!r) return null;
  const items = db().prepare("SELECT status, count(*) AS n FROM rollout_items WHERE rollout_id = ? GROUP BY status").all(id) as { status: string; n: number }[];
  return { id: r.id, release: JSON.parse(r.release) as Release, stages: JSON.parse(r.stages) as Stage[], stage: r.stage, status: r.status, counts: Object.fromEntries(items.map((i) => [i.status, i.n])) as Record<string, number> };
}

const setStatus = (id: string, status: RolloutStatus) => db().prepare("UPDATE rollouts SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), id);
export const pauseRollout = (id: string) => setStatus(id, "paused");

/** A fixed place 0-99 for each business in each rollout: the same businesses stay in "10%" when it runs again. */
export function bucketOf(rolloutId: string, workspaceId: string) {
  return crypto.createHash("sha256").update(`${rolloutId}:${workspaceId}`).digest().readUInt16BE(0) % 100;
}

function verticalsOf(workspaceId: string) {
  const keys = db().prepare("SELECT catalog_key FROM agents WHERE workspace_id = ? AND catalog_key LIKE 'industry.%'").all(workspaceId) as { catalog_key: string }[];
  const fromIds = identifyAgents(workspaceId).flatMap((i) => (i.key?.startsWith("industry.") ? [i.key] : []));
  return new Set([...keys.map((k) => k.catalog_key), ...fromIds].map((k) => catalogEntry(k)?.template?.vertical).filter(Boolean) as string[]);
}

/** Businesses the release concerns: those with an agent of a targeted kind, or (for new kinds) every business with a team. */
function concerns(workspaceId: string, release: Release) {
  const ids = identifyAgents(workspaceId);
  if (ids.some((i) => i.key && release.targets[i.key] && i.version < release.targets[i.key])) return true;
  if (pendingMigrations(workspaceId, release.id).length) return true;
  if (release.routines && Object.keys(release.routines).length) {
    const rows = db().prepare("SELECT catalog_key, catalog_version FROM routines WHERE workspace_id = ? AND catalog_key != ''").all(workspaceId) as { catalog_key: string; catalog_version: number }[];
    if (rows.some((r) => (release.routines![r.catalog_key] ?? 0) > r.catalog_version)) return true;
  }
  if (ids.some((i) => i.key && i.evidence !== "recorded")) return true; // adoption of a business made before versioning
  return !!release.add?.length && ids.some((i) => i.key === "ceo");
}

function matches(rolloutId: string, workspaceId: string, locale: string, f: StageFilter) {
  switch (f.kind) {
    case "single":
      return workspaceId === f.workspaceId;
    case "group":
      return f.workspaceIds.includes(workspaceId);
    case "percent":
      return bucketOf(rolloutId, workspaceId) < f.percent;
    case "market":
      return asLocale(locale) === asLocale(f.locale);
    case "vertical":
      return verticalsOf(workspaceId).has(f.vertical);
    case "agent":
      return identifyAgents(workspaceId).some((i) => i.key === f.key);
    case "all":
      return true;
  }
}

export type StageResult = { stage: number; applied: number; nothing: number; skipped: number; failed: number; paused: boolean; busy?: boolean };

/**
 * 7D.1: one server at a time per rollout. Two servers (or two operators) starting the same stage at once
 * would not upgrade a business twice anyway (one transaction per business, a fixed run id), but they would
 * race on the stage's bookkeeping. The lease makes the second one stop at once and say so. It expires on its
 * own (LEASE_MS) if its holder dies, and is renewed after every business.
 */
export const LEASE_MS = 60_000;
const HOLDER = `${process.pid}:${crypto.randomBytes(4).toString("hex")}`;
export function acquireLease(rolloutId: string, holder = HOLDER, at = now()): boolean {
  try {
    return tx(
      db(),
      () => {
        const cur = db().prepare("SELECT holder, expires_at FROM rollout_leases WHERE rollout_id = ?").get(rolloutId) as { holder: string; expires_at: number } | undefined;
        if (cur && cur.holder !== holder && cur.expires_at > at) return false;
        db().prepare("INSERT INTO rollout_leases (rollout_id, holder, expires_at) VALUES (?,?,?) ON CONFLICT(rollout_id) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at").run(rolloutId, holder, at + LEASE_MS);
        return true;
      },
      "IMMEDIATE"
    );
  } catch (e) {
    // Another process holds the database's write lock right now: that is "busy" too, not a failure.
    if (/SQLITE_BUSY|database is locked/i.test((e as Error).message)) return false;
    throw e;
  }
}
export function releaseLease(rolloutId: string, holder = HOLDER) {
  db().prepare("DELETE FROM rollout_leases WHERE rollout_id = ? AND holder = ?").run(rolloutId, holder);
}
export const leaseHolder = () => HOLDER;

/** Runs the rollout's current stage over every business it selects and that is not done yet. */
export async function runStage(rolloutId: string, opts: { onBusiness?: (ws: string) => void } = {}): Promise<StageResult> {
  const r = getRollout(rolloutId);
  if (!r) throw new Error("no such rollout");
  if (r.status === "done" || r.status === "rolled_back") throw new Error(`rollout is ${r.status}`);
  const stage = r.stages[r.stage];
  const out: StageResult = { stage: r.stage, applied: 0, nothing: 0, skipped: 0, failed: 0, paused: false };
  if (!acquireLease(rolloutId)) return { ...out, busy: true };
  try {
    return await runStageHeld(rolloutId, r, stage, out, opts);
  } finally {
    releaseLease(rolloutId);
  }
}

async function runStageHeld(rolloutId: string, r: NonNullable<ReturnType<typeof getRollout>>, stage: Stage, out: StageResult, opts: { onBusiness?: (ws: string) => void }) {
  setStatus(rolloutId, "running");
  const all = db().prepare("SELECT id, locale FROM workspaces ORDER BY id").all() as { id: string; locale: string }[];
  for (const w of all) {
    const st = (db().prepare("SELECT status FROM rollouts WHERE id = ?").get(rolloutId) as { status: RolloutStatus }).status;
    if (st === "paused") {
      out.paused = true;
      return out;
    }
    const item = db().prepare("SELECT status FROM rollout_items WHERE rollout_id = ? AND workspace_id = ?").get(rolloutId, w.id) as { status: string } | undefined;
    if (item && item.status !== "failed") continue;
    if (!matches(rolloutId, w.id, w.locale, stage.filter) || !concerns(w.id, r.release)) {
      out.skipped++;
      continue;
    }
    const runId = `${rolloutId}:${w.id}`;
    let status = "failed";
    let note = "";
    try {
      const res = applyUpgrade(w.id, r.release, { runId, rolloutId });
      status = res.status === "nothing_to_do" ? "nothing" : "applied";
      note = JSON.stringify({ upgraded: res.upgraded, adopted: res.adopted, added: res.added, conflicts: res.conflicts, grants: res.grantsWaiting });
      if (status === "applied") out.applied++;
      else out.nothing++;
    } catch (e) {
      note = (e as Error).message.slice(0, 200);
      out.failed++;
    }
    db()
      .prepare("INSERT INTO rollout_items (rollout_id, workspace_id, stage, status, run_id, note, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(rollout_id, workspace_id) DO UPDATE SET status=excluded.status, note=excluded.note, at=excluded.at")
      .run(rolloutId, w.id, r.stage, status, runId, note, now());
    opts.onBusiness?.(w.id);
    // Still ours? (A holder that stalled past its lease loses it, and stops rather than race the new one.)
    if (!acquireLease(rolloutId)) {
      out.busy = true;
      return out;
    }
    await new Promise((res) => setImmediate(res));
  }
  return out;
}

/** The next stage (only after the current one ran). The last stage done: the rollout is done. */
export function advanceRollout(rolloutId: string) {
  const r = getRollout(rolloutId);
  if (!r || r.status === "rolled_back") return null;
  const next = r.stage + 1;
  if (next >= r.stages.length) setStatus(rolloutId, "done");
  else db().prepare("UPDATE rollouts SET stage = ?, status = 'ready', updated_at = ? WHERE id = ?").run(next, now(), rolloutId);
  return getRollout(rolloutId);
}

export function resumeRollout(rolloutId: string) {
  setStatus(rolloutId, "ready");
}

/** Undo every business this rollout upgraded. Businesses the owner changed since are left and reported. */
export function rollbackRollout(rolloutId: string) {
  const items = db().prepare("SELECT workspace_id, run_id FROM rollout_items WHERE rollout_id = ? AND status = 'applied'").all(rolloutId) as { workspace_id: string; run_id: string }[];
  let restored = 0;
  const blocked: { workspaceId: string; agentId: string; reason: string }[] = [];
  for (const it of items) {
    const res = rollbackUpgrade(it.workspace_id, it.run_id);
    restored += res.restored + res.removed;
    for (const b of res.blocked) blocked.push({ workspaceId: it.workspace_id, ...b });
    db().prepare("UPDATE rollout_items SET status = ? WHERE rollout_id = ? AND workspace_id = ?").run(res.blocked.length ? "rollback_partial" : "rolled_back", rolloutId, it.workspace_id);
  }
  setStatus(rolloutId, "rolled_back");
  return { restored, blocked };
}
