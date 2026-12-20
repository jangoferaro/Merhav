/**
 * 7C: two processes on one database file. While another connection holds the write lock (another
 * server process mid-upgrade), an upgrade does not start at all: it fails cleanly, writes nothing, and
 * succeeds when run again. Also: an old version whose text equals the new one in some fields is still
 * recognised as the old version (regression found while building the rollout test).
 */
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../../db";
import { installTeam } from "../../modules/team";
import { identifyAgents } from "../identify";
import { applyUpgrade } from "../engine";
import { DEMO_TARGETS, fresh, makeLegacy, registerDemoV2, snapshotBusiness } from "./setup";

const files: string[] = [];
afterEach(() => {
  for (const f of files.splice(0)) for (const x of [f, `${f}-wal`, `${f}-shm`]) fs.rmSync(x, { force: true });
});

describe("concurrency across processes", () => {
  it("a locked database: the upgrade does not start, nothing is written, a retry succeeds", () => {
    fresh();
    const file = path.join(os.tmpdir(), `7c-${process.pid}-${Date.now()}.db`);
    files.push(file);
    setDb(openDb(file));
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','x','he','business',0)").run();
    installTeam("he1");
    const rel = registerDemoV2();
    const before = snapshotBusiness("he1");
    const other = openDb(file);
    other.exec("BEGIN IMMEDIATE"); // the other process is writing
    expect(() => applyUpgrade("he1", rel, { runId: "r1" })).toThrow(/locked|busy/i);
    other.exec("ROLLBACK");
    other.close();
    expect(snapshotBusiness("he1")).toBe(before);
    expect(applyUpgrade("he1", rel, { runId: "r1" }).upgraded).toBe(4);
  });
});

describe("version recognition", () => {
  it("an old agent whose instructions did not change in v2 is still recognised as v1 and upgraded (he, it)", () => {
    fresh();
    for (const ws of ["he1", "it1"]) {
      installTeam(ws);
      makeLegacy(ws);
    }
    registerDemoV2();
    for (const ws of ["he1", "it1"]) {
      const social = identifyAgents(ws).find((i) => i.key === "social")!;
      // The newest real version with this text: the demo changed no text. Round 2 (owner decision): social v3 renames
      // Luca's label in Italian only; in Hebrew v3 is v2's exact text, so a Hebrew agent is recognised as v2.
      expect(social.version).toBe(DEMO_TARGETS.social - (ws === "he1" ? 2 : 1));
      expect(applyUpgrade(ws, { id: "demo-next", targets: { social: DEMO_TARGETS.social } }).upgraded).toBe(1);
      expect(JSON.parse((db().prepare("SELECT tools FROM agents WHERE workspace_id = ? AND catalog_key = 'social'").get(ws) as { tools: string }).tools)).toContain("read_data");
    }
  });
});
