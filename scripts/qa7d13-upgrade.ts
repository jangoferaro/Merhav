/**
 * 7D.13-H (QA, local only): applies the 7D.13 agent release to the businesses of a database that an
 * older build (b2ab6f9) created, checks the owner's edits are kept, rolls back and checks the agents are
 * exactly as before, then applies again (and once more: already applied).
 * Usage: AGENT_UPGRADES=manual tsx scripts/qa7d13-upgrade.ts <platform.db>
 */
import { db, openDb, setDb } from "../server/db";
import { applyUpgrade, planUpgrade, rollbackUpgrade } from "../server/upgrades/engine";
import { RELEASE_7D13 } from "../server/upgrades/releases";

setDb(openDb(process.argv[2]));
const snap = (ws: string) =>
  JSON.stringify(db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, parent_id, widget_enabled, catalog_key, catalog_version FROM agents WHERE workspace_id = ? ORDER BY id").all(ws));
const out: Record<string, unknown> = {};
for (const { id: ws, name } of db().prepare("SELECT id, name FROM workspaces").all() as { id: string; name: string }[]) {
  const before = snap(ws);
  const plan = planUpgrade(ws, RELEASE_7D13);
  const r1 = applyUpgrade(ws, RELEASE_7D13);
  const agents = db().prepare("SELECT catalog_key, name, instructions, tools, catalog_version FROM agents WHERE workspace_id = ?").all(ws) as { catalog_key: string; name: string; instructions: string; tools: string; catalog_version: number }[];
  const by = (k: string) => agents.find((a) => a.catalog_key === k)!;
  const kept = {
    collectionsName: by("collections")?.name,
    reputationOwnerLine: /רק אחרי הטיפול השני|solo dopo il secondo trattamento/.test(by("reputation")?.instructions ?? ""),
    remindersNoMessaging: !(JSON.parse(by("reminders")?.tools ?? "[]") as string[]).includes("messaging"),
    versions: Object.fromEntries(Object.keys(RELEASE_7D13.targets).map((k) => [k, by(k)?.catalog_version])),
  };
  const rb = rollbackUpgrade(ws, r1.runId);
  const restoredExactly = snap(ws) === before;
  const r2 = applyUpgrade(ws, RELEASE_7D13);
  const r3 = applyUpgrade(ws, RELEASE_7D13);
  out[name] = {
    plan: { agents: plan.agents.length, needsHuman: plan.needsHuman, blocked: plan.blocked, conflicts: plan.agents.flatMap((a) => a.conflicts.map((c) => `${a.key}: ${c}`)).slice(0, 6), kept: plan.agents.flatMap((a) => a.kept.map((c) => `${a.key}: ${c}`)).slice(0, 8) },
    apply: { status: r1.status, upgraded: r1.upgraded, adopted: r1.adopted, conflicts: r1.conflicts, grantsWaiting: r1.grantsWaiting, migrated: r1.migrated },
    kept,
    rollback: { ...rb, restoredExactly },
    reapply: r2.status,
    again: r3.status,
  };
}
console.log(JSON.stringify(out, null, 1));
