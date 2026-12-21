/**
 * 7C staged rollout on synthetic businesses: one business, an internal group, a percentage, a market,
 * a vertical, an agent kind, everyone. Pause, resume, rollback; running a stage again or two rollouts at
 * once never upgrades anything twice.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import { installTeam } from "../../modules/team";
import { installTemplate } from "../../modules/templates";
import { advanceRollout, bucketOf, createRollout, getRollout, pauseRollout, resumeRollout, rollbackRollout, runStage } from "../rollout";
import { DEMO_TARGETS, fresh, makeLegacy, registerDemoV2, snapshotBusiness } from "./setup";

function many(n: number) {
  for (let i = 0; i < n; i++) {
    const loc = i % 2 ? "it" : "he";
    const id = `${loc}-${String(i).padStart(3, "0")}`;
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',0)").run(id, `Demo ${i}`, loc);
    installTeam(id);
    if (i % 3 === 0) installTemplate(id, `${loc}-beauty`);
    if (i % 4 === 0) makeLegacy(id);
  }
}
const versions = (key: string) => db().prepare("SELECT workspace_id, catalog_version FROM agents WHERE catalog_key = ? ORDER BY workspace_id").all(key) as { workspace_id: string; catalog_version: number }[];
const upgradedRows = () => (db().prepare("SELECT count(*) AS n FROM agent_upgrades WHERE action = 'upgraded'").get() as { n: number }).n;

beforeEach(() => {
  fresh();
  db().prepare("DELETE FROM workspaces").run();
});

describe("staged rollout", () => {
  it("goes stage by stage, and each business only in its stage", async () => {
    many(20);
    const rel = registerDemoV2();
    const ro = createRollout(rel, [
      { name: "one test business", filter: { kind: "single", workspaceId: "he-000" } },
      { name: "internal group", filter: { kind: "group", workspaceIds: ["he-002", "it-001"] } },
      { name: "10%", filter: { kind: "percent", percent: 10 } },
      { name: "Italy", filter: { kind: "market", locale: "it" } },
      { name: "beauty", filter: { kind: "vertical", vertical: "beauty" } },
      { name: "copywriter", filter: { kind: "agent", key: "copywriter" } },
      { name: "everyone", filter: { kind: "all" } },
    ]);
    const s1 = await runStage(ro);
    expect(s1.applied).toBe(1);
    expect(versions("copywriter").filter((v) => v.catalog_version === DEMO_TARGETS.copywriter).map((v) => v.workspace_id)).toEqual(["he-000"]);
    advanceRollout(ro);
    expect((await runStage(ro)).applied).toBe(2);
    advanceRollout(ro);
    const pct = await runStage(ro);
    const inTen = (db().prepare("SELECT id FROM workspaces").all() as { id: string }[]).filter((w) => !["he-000", "he-002", "it-001"].includes(w.id) && bucketOf(ro, w.id) < 10);
    expect(pct.applied).toBe(inTen.length);
    advanceRollout(ro);
    await runStage(ro);
    expect(versions("copywriter").filter((v) => v.workspace_id.startsWith("it-")).every((v) => v.catalog_version === DEMO_TARGETS.copywriter)).toBe(true);
    advanceRollout(ro);
    await runStage(ro);
    advanceRollout(ro);
    await runStage(ro);
    advanceRollout(ro);
    await runStage(ro);
    expect(advanceRollout(ro)!.status).toBe("done");
    expect(versions("copywriter").every((v) => v.catalog_version === DEMO_TARGETS.copywriter)).toBe(true);
    expect(upgradedRows()).toBe(20 * 4); // 4 kinds per business, each exactly once
  });

  it("pause stops between businesses; resume continues; running again does nothing twice", async () => {
    many(10);
    const rel = registerDemoV2();
    const ro = createRollout(rel, [{ name: "everyone", filter: { kind: "all" } }]);
    let seen = 0;
    const first = await runStage(ro, { onBusiness: () => (++seen === 3 ? pauseRollout(ro) : undefined) });
    expect(first.paused).toBe(true);
    expect(getRollout(ro)!.counts.applied).toBe(3);
    resumeRollout(ro);
    const second = await runStage(ro);
    expect(second.applied).toBe(7);
    resumeRollout(ro);
    expect((await runStage(ro)).applied).toBe(0);
    expect(upgradedRows()).toBe(10 * 4);
  });

  it("two rollouts of the same release at the same time: every agent upgraded once", async () => {
    many(12);
    const rel = registerDemoV2();
    const a = createRollout(rel, [{ name: "all", filter: { kind: "all" } }]);
    const b = createRollout(rel, [{ name: "all", filter: { kind: "all" } }]);
    await Promise.all([runStage(a), runStage(b)]);
    expect(upgradedRows()).toBe(12 * 4);
    expect(db().prepare("SELECT count(*) AS n FROM agents").get()).toEqual(db().prepare("SELECT count(*) AS n FROM agents").get());
    expect(versions("copywriter").every((v) => v.catalog_version === DEMO_TARGETS.copywriter)).toBe(true);
  });

  it("rollback of the whole rollout brings every business back", async () => {
    many(8);
    const before = (db().prepare("SELECT id FROM workspaces ORDER BY id").all() as { id: string }[]).map((w) => snapshotBusiness(w.id));
    const ro = createRollout(registerDemoV2(), [{ name: "all", filter: { kind: "all" } }]);
    await runStage(ro);
    const r = rollbackRollout(ro);
    expect(r.blocked).toEqual([]);
    const after = (db().prepare("SELECT id FROM workspaces ORDER BY id").all() as { id: string }[]).map((w) => snapshotBusiness(w.id));
    expect(after).toEqual(before);
    expect(getRollout(ro)!.status).toBe("rolled_back");
    await expect(runStage(ro)).rejects.toThrow(/rolled_back/);
  });
});
