// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * 7D.1-A: shared team rules read at run time from one versioned source; the old boot renames as a
 * controlled, recorded, reversible migration; versions of routines; one server at a time per rollout
 * (with two real processes on one database file).
 */
import { GRAMMAR_CLAUSES } from "../../../shared/locale";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../../db";
import { ENV } from "../../env";
import { installTeam } from "../../modules/team";
import { buildSystemPrompt, getAgent } from "../../modules/agents";
import { TEAM_HE } from "../../../shared/team/he";
import { TEAM_IT } from "../../../shared/team/it";
import { latestRoutineVersion, registerRoutineVersion } from "../catalog";
import { registerSharedRules, sharedRulesFor } from "../coreRules";
import { applyUpgrade, approveGrant, planUpgrade, rollbackUpgrade } from "../engine";
import { acquireLease, createRollout, getRollout, LEASE_MS, releaseLease } from "../rollout";
import { agentByKey, fresh, makeLegacy, registerDemoV2, snapshotBusiness } from "./setup";

(ENV as { market?: unknown }).market = null;
const NONE = { id: "none", targets: {} };
const prompt = (ws: string, id: string) => buildSystemPrompt(getAgent(ws, id)!, "web", []).replace(/\d{4}-\d{2}-\d{2}/g, "DATE");
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

/** A business installed before 7D.1: every team member carries a copy of the shared rules in `rules`. */
function makePre7D(ws: string) {
  const shared = ws === "he1" ? TEAM_HE.sharedRules : TEAM_IT.sharedRules;
  db().prepare("UPDATE agents SET rules = CASE WHEN rules = '' THEN ? ELSE rules || char(10) || ? END, shared_rules = 'inline' WHERE workspace_id = ? AND catalog_key NOT LIKE 'industry.%'").run(shared, shared, ws);
}

describe("7D.1 shared rules at run time", () => {
  it("a new install keeps only its own rules; the prompt has the shared rules once (he and it)", () => {
    fresh();
    for (const ws of ["he1", "it1"]) {
      installTeam(ws);
      const shared = sharedRulesFor(ws === "he1" ? "he" : "it")!.text;
      const ceo = agentByKey(ws, "ceo") as unknown as { id: string; rules: string; shared_rules: string };
      expect(ceo.shared_rules).toBe("runtime");
      expect(ceo.rules.includes(shared)).toBe(false);
      expect(count(prompt(ws, ceo.id), shared)).toBe(1);
    }
  });

  it("an old business: the copy moves to run time, the prompt is byte for byte the same, rollback restores the copy", () => {
    fresh();
    for (const ws of ["he1", "it1"]) {
      installTeam(ws);
      makePre7D(ws);
      makeLegacy(ws);
      const ids = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? ORDER BY id").all(ws) as { id: string }[]).map((r) => r.id);
      const before = ids.map((id) => prompt(ws, id));
      const snap = snapshotBusiness(ws);
      const res = applyUpgrade(ws, NONE, { runId: `m-${ws}` });
      expect(res.migrated).toBeGreaterThanOrEqual(ids.length);
      expect((db().prepare("SELECT count(*) n FROM agents WHERE workspace_id = ? AND shared_rules = 'inline'").get(ws) as { n: number }).n).toBe(0);
      // T12: the only other change is Italy's language rule v2 (coreTexts.ts): the Hebrew grammar clause is gone.
      expect(ids.map((id) => prompt(ws, id))).toEqual(ws === "it1" ? before.map((p) => p.replace(GRAMMAR_CLAUSES.he, "")) : before);
      // Running again does nothing.
      expect(applyUpgrade(ws, NONE, { runId: `m2-${ws}` }).status).toBe("nothing_to_do");
      rollbackUpgrade(ws, `m-${ws}`);
      expect(snapshotBusiness(ws)).toBe(snap);
      expect((db().prepare("SELECT count(*) n FROM platform_migrations WHERE workspace_id = ?").get(ws) as { n: number }).n).toBe(0);
    }
  });

  it("a copy the owner edited is not removed and nothing is added at run time", () => {
    fresh();
    installTeam("he1");
    makePre7D("he1");
    const cmo = agentByKey("he1", "cmo")!;
    db().prepare("UPDATE agents SET rules = replace(rules, ?, ?) WHERE id = ?").run(TEAM_HE.sharedRules.slice(0, 20), "הכלל שלי: ", cmo.id);
    const edited = (db().prepare("SELECT rules FROM agents WHERE id = ?").get(cmo.id) as { rules: string }).rules;
    applyUpgrade("he1", NONE, { runId: "m" });
    const after = db().prepare("SELECT rules, shared_rules FROM agents WHERE id = ?").get(cmo.id) as { rules: string; shared_rules: string };
    expect(after).toEqual({ rules: edited, shared_rules: "inline" });
    expect(count(prompt("he1", cmo.id), TEAM_HE.sharedRules.slice(40, 120))).toBe(1);
  });

  it("a new version of the shared rules reaches every runtime agent with no merge, and only in its market", () => {
    fresh();
    installTeam("he1");
    installTeam("it1");
    registerSharedRules("he", { date: "2026-12-15", summary: "DEMO", text: `${TEAM_HE.sharedRules}\n- [הדגמה] כלל משותף חדש.`, demo: true });
    expect(prompt("he1", agentByKey("he1", "social")!.id)).toContain("[הדגמה] כלל משותף חדש");
    expect(prompt("it1", agentByKey("it1", "social")!.id)).not.toContain("[הדגמה]");
  });

  it("the dry run changes nothing, and lists the migrations it would run", () => {
    fresh();
    installTeam("he1");
    makePre7D("he1");
    makeLegacy("he1");
    const snap = snapshotBusiness("he1");
    const plan = planUpgrade("he1", registerDemoV2());
    expect(plan.migrations.find((m) => m.id === "shared-rules-runtime")!.changes).toBeGreaterThan(20);
    expect(snapshotBusiness("he1")).toBe(snap);
    expect((db().prepare("SELECT count(*) n FROM platform_migrations").get() as { n: number }).n).toBe(0);
    // And the plan matches the real run.
    expect(applyUpgrade("he1", registerDemoV2(), { runId: "r" }).upgraded).toBe(plan.agents.filter((a) => a.to > a.from).length);
  });
});

describe("7D.1 old names: only on agents identified by content", () => {
  it("he: a CEO still called Noa becomes Maya; an owner's own agent called Noa stays Noa", () => {
    fresh();
    installTeam("he1");
    makeLegacy("he1");
    const ceo = agentByKey("he1", "ceo") ?? (db().prepare("SELECT * FROM agents WHERE workspace_id='he1' AND department='ceo'").get() as { id: string });
    db().prepare("UPDATE agents SET name = ? WHERE id = ?").run('נועה · מנכ"לית', ceo.id);
    db()
      .prepare("INSERT INTO agents (id, workspace_id, name, role, description, instructions, tools, rules, public_token, created_at) VALUES ('own','he1',?, 'specialist','שלי','סוכנת שלי',?, '', 'tok-own', 0)")
      .run('נועה · מנכ"לית', "[]");
    const res = applyUpgrade("he1", NONE, { runId: "n" });
    expect(res.migrated).toBeGreaterThan(0);
    expect((db().prepare("SELECT name FROM agents WHERE id = ?").get(ceo.id) as { name: string }).name).toBe('מאיה · מנכ"לית');
    expect((db().prepare("SELECT name FROM agents WHERE id = 'own'").get() as { name: string }).name).toBe('נועה · מנכ"לית');
    rollbackUpgrade("he1", "n");
    expect((db().prepare("SELECT name FROM agents WHERE id = ?").get(ceo.id) as { name: string }).name).toBe('נועה · מנכ"לית');
  });

  it("it: Marco the director becomes Chiara with the feminine wording; the weekly routine is renamed; a renamed agent is left alone", () => {
    fresh();
    installTeam("it1");
    makeLegacy("it1");
    const ceo = db().prepare("SELECT id, instructions FROM agents WHERE workspace_id='it1' AND department='ceo' AND parent_id IS NULL").get() as { id: string; instructions: string };
    const old = ceo.instructions.split("Sei Chiara, la direttrice del team").join("Sei il direttore del team").split("sai rispondere da sola").join("sai rispondere da solo");
    db().prepare("UPDATE agents SET name = 'Marco · Direttore', instructions = ? WHERE id = ?").run(old, ceo.id);
    db().prepare("UPDATE routines SET name = 'Il punto settimanale del direttore' WHERE workspace_id = 'it1' AND name = 'Il punto settimanale della direttrice'").run();
    // The owner renamed the copywriter to their own choice: not touched.
    db().prepare("UPDATE agents SET name = 'Beatrice · Testi' WHERE workspace_id = 'it1' AND name = 'Noemi · Copywriter'").run();
    applyUpgrade("it1", NONE, { runId: "n" });
    const after = db().prepare("SELECT name, instructions FROM agents WHERE id = ?").get(ceo.id) as { name: string; instructions: string };
    expect(after.name).toBe("Chiara · Direttrice");
    expect(after.instructions).toBe(ceo.instructions);
    expect(db().prepare("SELECT 1 FROM routines WHERE workspace_id='it1' AND name = 'Il punto settimanale della direttrice'").get()).toBeTruthy();
    expect(db().prepare("SELECT 1 FROM agents WHERE workspace_id='it1' AND name = 'Beatrice · Testi'").get()).toBeTruthy();
  });

  it("the server start no longer renames by name", () => {
    fresh();
    db()
      .prepare("INSERT INTO agents (id, workspace_id, name, role, department, description, instructions, tools, rules, public_token, created_at) VALUES ('m','it1','Marco · Direttore','manager','ceo','x','y','[]','', 'tok-m', 0)")
      .run();
    const file = path.join(os.tmpdir(), `7d1-boot-${process.pid}.db`);
    try {
      db().exec(`VACUUM INTO '${file}'`);
      const again = openDb(file); // runs every boot migration
      expect((again.prepare("SELECT name FROM agents WHERE id = 'm'").get() as { name: string }).name).toBe("Marco · Direttore");
      again.close();
    } finally {
      for (const x of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(x, { force: true });
    }
  });
});

describe("7D.1 routine versions", () => {
  function setup() {
    fresh();
    installTeam("he1");
    const r = db().prepare("SELECT * FROM routines WHERE workspace_id='he1' AND catalog_key = 'ceo#0'").get() as { id: string; prompt: string; every_minutes: number; enabled: number; catalog_version: number };
    expect(r.catalog_version).toBe(latestRoutineVersion("ceo#0"));
    return r;
  }

  it("a new task text arrives; on/off and the schedule stay the owner's; a new schedule is only proposed", () => {
    const r = setup();
    db().prepare("UPDATE routines SET enabled = 1, every_minutes = 4320 WHERE id = ?").run(r.id); // the owner's choices
    // 7D.13-P: the demo is the routine's NEXT version (whatever the newest real one is), not "version 2".
    const v = registerRoutineVersion("ceo#0", { date: "2026-12-15", summary: "DEMO", addsCost: false, demo: true, patch: (c) => ({ ...c, prompt: `${c.prompt} [v2]`, every_minutes: 1440 }) });
    const res = applyUpgrade("he1", { id: "r2", targets: {}, routines: { "ceo#0": v } }, { runId: "r2" });
    expect(res.routines).toBe(1);
    const after = db().prepare("SELECT prompt, enabled, every_minutes, catalog_version FROM routines WHERE id = ?").get(r.id);
    expect(after).toEqual({ prompt: `${r.prompt} [v2]`, enabled: 1, every_minutes: 4320, catalog_version: v });
    expect(db().prepare("SELECT reason FROM agent_conflicts WHERE field = 'routine.every_minutes'").get()).toEqual({ reason: "schedule_proposed:1440" });
    rollbackUpgrade("he1", "r2");
    expect(db().prepare("SELECT prompt, enabled, every_minutes, catalog_version FROM routines WHERE id = ?").get(r.id)).toEqual({ prompt: r.prompt, enabled: 1, every_minutes: 4320, catalog_version: v - 1 });
  });

  it("a task text the owner edited is kept and reviewed; a paused routine stays paused", () => {
    const r = setup();
    db().prepare("UPDATE routines SET prompt = 'שלי' WHERE id = ?").run(r.id);
    const v = registerRoutineVersion("ceo#0", { date: "2026-12-15", summary: "DEMO", addsCost: false, demo: true, patch: (c) => ({ ...c, prompt: `${c.prompt} [v2]` }) });
    applyUpgrade("he1", { id: "r2", targets: {}, routines: { "ceo#0": v } }, { runId: "r2" });
    expect(db().prepare("SELECT prompt, enabled FROM routines WHERE id = ?").get(r.id)).toEqual({ prompt: "שלי", enabled: 0 });
    expect(db().prepare("SELECT 1 FROM agent_conflicts WHERE field = 'routine.prompt'").get()).toBeTruthy();
  });

  it("a version that costs more waits for the owner's yes; the yes applies it and nothing else", () => {
    const r = setup();
    const v = registerRoutineVersion("ceo#0", { date: "2026-12-15", summary: "DEMO: web research every week", addsCost: true, demo: true, patch: (c) => ({ ...c, prompt: `${c.prompt} [paid]` }) });
    const snap = snapshotBusiness("he1");
    applyUpgrade("he1", { id: "r2", targets: {}, routines: { "ceo#0": v } }, { runId: "r2" });
    expect(snapshotBusiness("he1")).toBe(snap);
    const g = db().prepare("SELECT agent_id, tool, status FROM agent_grants WHERE tool LIKE 'routine:%'").get() as { agent_id: string; tool: string; status: string };
    expect(g).toMatchObject({ tool: "routine:ceo#0", status: "waiting" });
    expect(approveGrant("he1", g.agent_id, g.tool)).toBe(true);
    const after = db().prepare("SELECT prompt, enabled, catalog_version FROM routines WHERE id = ?").get(r.id);
    expect(after).toEqual({ prompt: `${r.prompt} [paid]`, enabled: 0, catalog_version: v });
    // The agent's tools did not gain a "routine:" entry.
    expect((db().prepare("SELECT tools FROM agents WHERE id = ?").get(g.agent_id) as { tools: string }).tools).not.toContain("routine:");
  });

  it("an old business's routines learn their kind only when their text is exactly the catalog's", () => {
    fresh();
    installTeam("he1");
    makeLegacy("he1");
    db().prepare("UPDATE routines SET catalog_key = '', catalog_version = 0, base = '' WHERE workspace_id = 'he1'").run();
    db().prepare("UPDATE routines SET prompt = 'שלי' WHERE workspace_id = 'he1' AND name = ?").run(TEAM_HE.routines[1].name);
    applyUpgrade("he1", NONE, { runId: "a" });
    const rows = db().prepare("SELECT name, catalog_key FROM routines WHERE workspace_id = 'he1'").all() as { name: string; catalog_key: string }[];
    expect(rows.find((x) => x.name === TEAM_HE.routines[1].name)!.catalog_key).toBe("");
    expect(rows.filter((x) => x.catalog_key).length).toBe(rows.length - 1);
  });
});

describe("7D.1 one server at a time per rollout", () => {
  const files: string[] = [];
  afterEach(() => {
    for (const f of files.splice(0)) for (const x of [f, `${f}-wal`, `${f}-shm`]) fs.rmSync(x, { force: true });
  });

  it("the lease: a second holder is refused until the first releases or expires", () => {
    fresh();
    expect(acquireLease("ro1", "A", 1000)).toBe(true);
    expect(acquireLease("ro1", "B", 2000)).toBe(false);
    expect(acquireLease("ro1", "A", 3000)).toBe(true); // renew
    expect(acquireLease("ro1", "B", 3000 + LEASE_MS + 1)).toBe(true); // A died
    releaseLease("ro1", "A"); // not A's any more: nothing happens
    expect(acquireLease("ro1", "A", 4000 + LEASE_MS)).toBe(false);
  });

  it("two processes run the same stage at once: one runs it, the other stops; nothing is done twice", async () => {
    fresh();
    const file = path.join(os.tmpdir(), `7d1-two-${process.pid}-${Date.now()}.db`);
    files.push(file);
    setDb(openDb(file));
    const wss = Array.from({ length: 12 }, (_, i) => `w${i}`);
    for (const ws of wss) {
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',0)").run(ws, ws, Number(ws.slice(1)) % 2 ? "it" : "he");
      installTeam(ws);
      makeLegacy(ws);
    }
    const rel = registerDemoV2();
    const id = createRollout(rel, [{ name: "all", filter: { kind: "all" } }]);
    db().close();
    const tsx = path.join(process.cwd(), "node_modules/.bin/tsx");
    const run = () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const p = spawn(tsx, ["scripts/rollout-worker.ts", file, id, "40"], { cwd: process.cwd(), env: { ...process.env, NODE_NO_WARNINGS: "1" } });
        let out = "";
        p.stdout.on("data", (b) => (out += b));
        p.stderr.on("data", (b) => (out += b));
        p.on("exit", () => {
          try {
            resolve(JSON.parse(out.trim().split("\n").pop()!));
          } catch (e) {
            reject(new Error(`worker output: ${out}`));
          }
        });
      });
    const [a, b] = await Promise.all([run(), run()]);
    setDb(openDb(file));
    const busy = [a, b].filter((x) => x.busy);
    const ran = [a, b].filter((x) => !x.busy && !x.error);
    expect(busy.length).toBe(1);
    expect(ran.length).toBe(1);
    expect(ran[0].applied).toBe(wss.length);
    // Every business upgraded exactly once: one run id each, each agent once per action.
    const runs = db().prepare("SELECT workspace_id, count(DISTINCT run_id) n FROM agent_upgrades GROUP BY workspace_id").all() as { n: number }[];
    expect(runs.length).toBe(wss.length);
    expect(runs.every((r) => r.n === 1)).toBe(true);
    const dup = db().prepare("SELECT count(*) n FROM (SELECT agent_id, action FROM agent_upgrades GROUP BY agent_id, action HAVING count(*) > 1)").get() as { n: number };
    expect(dup.n).toBe(0);
    expect(getRollout(id)!.counts.applied).toBe(wss.length);
    expect(db().prepare("SELECT count(*) n FROM rollout_leases").get()).toEqual({ n: 0 });
    // Run again after: nothing more to do.
    const again = JSON.parse(execFileSync(tsx, ["scripts/rollout-worker.ts", file, id, "0"], { env: { ...process.env, NODE_NO_WARNINGS: "1" } }).toString().trim().split("\n").pop()!);
    expect(again.applied).toBe(0);
  }, 60_000);
});
