/**
 * 7C local load test: synthetic businesses only, on a temporary database file that is deleted at the end.
 * Steps of growing size; each step measures the time and memory of: set-up, dry run for all, a full
 * rollout, a second rollout of the same release (must change nothing), and a full rollback.
 * Stops early if the process passes MAX_RSS_MB, so the development machine stays responsive.
 * Usage: npx tsx scripts/upgrade-load.ts [50,200,500,1000]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, openDb, setDb } from "../server/db";
import { installTeam } from "../server/modules/team";
import { installTemplate } from "../server/modules/templates";
import { planUpgrade } from "../server/upgrades/engine";
import { createRollout, rollbackRollout, runStage } from "../server/upgrades/rollout";
import { makeLegacy, registerDemoV2 } from "../server/upgrades/tests/setup";
import { resetCatalog } from "../server/upgrades/catalog";
import { ENV } from "../server/env";

// Both markets in one database (as in the tests), whatever this machine's MARKET is.
(ENV as { market?: unknown }).market = undefined;

const MAX_RSS_MB = 1500;
const steps = (process.argv[2] ?? "50,200,500,1000").split(",").map(Number);
const mb = (n: number) => Math.round(n / 1048576);
const out: Record<string, unknown>[] = [];

for (const n of steps) {
  resetCatalog();
  const file = path.join(os.tmpdir(), `7c-load-${process.pid}-${n}.db`);
  for (const x of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(x, { force: true });
  setDb(openDb(file));
  db().exec("PRAGMA journal_mode = WAL");
  let peak = 0;
  const sample = () => (peak = Math.max(peak, process.memoryUsage().rss));
  const t = (label: string, f: () => unknown) => {
    const s = performance.now();
    const r = f();
    sample();
    return { label, ms: Math.round(performance.now() - s), r };
  };
  const ta = async (label: string, f: () => Promise<unknown>) => {
    const s = performance.now();
    const r = await f();
    sample();
    return { label, ms: Math.round(performance.now() - s), r };
  };

  const setup = t("setup", () => {
    for (let i = 0; i < n; i++) {
      const loc = i % 2 ? "it" : "he";
      const id = `syn-${loc}-${String(i).padStart(5, "0")}`;
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',0)").run(id, `Synthetic ${i}`, loc);
      installTeam(id);
      if (i % 3 === 0) installTemplate(id, `${loc}-beauty`);
      if (i % 4 === 0) makeLegacy(id);
      if (i % 50 === 0) sample();
    }
  });
  const rel = registerDemoV2();
  const ids = (db().prepare("SELECT id FROM workspaces").all() as { id: string }[]).map((w) => w.id);
  const dry = t("dry run, all businesses", () => ids.reduce((a, id) => a + planUpgrade(id, rel).agents.length, 0));
  const ro = createRollout(rel, [{ name: "all", filter: { kind: "all" } }]);
  const apply = await ta("rollout, all", () => runStage(ro));
  const ro2 = createRollout(rel, [{ name: "all", filter: { kind: "all" } }]);
  const again = await ta("same release again", () => runStage(ro2));
  const back = t("rollback, all", () => rollbackRollout(ro));
  const agents = (db().prepare("SELECT count(*) AS n FROM agents").get() as { n: number }).n;
  const size = fs.statSync(file).size + (fs.existsSync(`${file}-wal`) ? fs.statSync(`${file}-wal`).size : 0);
  db().close();
  for (const x of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(x, { force: true });
  const row = {
    businesses: n,
    agents,
    setup_ms: setup.ms,
    dry_run_ms: dry.ms,
    dry_run_per_business_ms: +(dry.ms / n).toFixed(2),
    rollout_ms: apply.ms,
    rollout_per_business_ms: +(apply.ms / n).toFixed(2),
    rollout: apply.r,
    rerun_ms: again.ms,
    rerun: again.r,
    rollback_ms: back.ms,
    rollback_blocked: (back.r as { blocked: unknown[] }).blocked.length,
    peak_rss_mb: mb(peak),
    db_mb: +(size / 1048576).toFixed(1),
  };
  out.push(row);
  console.log(JSON.stringify(row));
  if (mb(peak) > MAX_RSS_MB) {
    console.log(`stopping: memory ${mb(peak)} MB passed ${MAX_RSS_MB} MB`);
    break;
  }
}
fs.writeFileSync(path.join("docs/agents-audit/7c/load.json"), JSON.stringify({ synthetic: true, node: process.version, cpus: os.cpus().length, at: new Date().toISOString(), steps: out }, null, 2));
