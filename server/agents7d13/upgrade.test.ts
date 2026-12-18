/**
 * 7D.13-D: existing businesses reach the upgraded agents only through the release (RELEASE_7D13), with the
 * owner's changes kept and a full rollback. Two old businesses with different data:
 *   he1  made before versioning (adopted by evidence); the owner renamed the reputation agent, added a
 *        personal line to the reminders agent and took "messaging" away from retention;
 *   it1  installed with version 1 recorded; the owner took "knowledge" away from collections.
 * Level: code-proof (real installer, real engine, real tool building; the model is scripted).
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { saveAgent, getAgent, runAgentTurn } = await import("../modules/agents");
const { catalogContent, catalogEntry, latestVersion } = await import("../upgrades/catalog");
const { applyUpgrade, planUpgrade, rollbackUpgrade } = await import("../upgrades/engine");
const { RELEASE_7D13, RELEASES_7D13, RELEASE_7D13_BOOKING, RELEASE_7D13P, RELEASE_T5_HANDOFF } = await import("../upgrades/releases");
const { pick } = await import("../upgrades/merge");
const { deniedTools } = await import("../precedence");
const { fresh, makeLegacy, snapshotBusiness, agentByKey } = await import("../upgrades/tests/setup");

const KEYS = Object.keys(RELEASE_7D13.targets);
const loc = (ws: string) => (ws === "he1" ? "he" : "it");

/** The business as it was before 7D.13: every targeted agent holds version 1. */
function atV1(ws: string, legacy: boolean) {
  installTeam(ws);
  for (const k of KEYS) {
    const v1 = catalogContent(k, loc(ws), 1)!;
    const a = agentByKey(ws, k)!;
    db().prepare("UPDATE agents SET description = ?, instructions = ?, tools = ?, catalog_version = 1 WHERE id = ?").run(v1.description, v1.instructions, JSON.stringify(v1.tools), a.id);
    db().prepare("UPDATE agent_base SET version = 1, base = ? WHERE agent_id = ?").run(JSON.stringify(pick(v1)), a.id);
  }
  if (legacy) makeLegacy(ws);
}
const toolsOf = async (ws: string, key: string) => {
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  const id = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND (catalog_key = ? OR id = ?)").get(ws, key, key) as { id: string }).id;
  await runAgentTurn({ agent: getAgent(ws, id)!, channel: "web", history: [], userText: "task", depth: 1 } as never);
  return calls[0].tools?.map((t) => t.name) ?? [];
};

describe("7D.13-D release on old businesses", () => {
  it("every targeted kind is at version 2 in the catalog, in both markets; the designer is not part of it", () => {
    for (const r of RELEASES_7D13) {
      // collections has a later version too (7D.13-C2, the payments ledger): its version 2 is still this one.
      expect(latestVersion(r.key)).toBe(r.key === "collections" ? 3 : 2);
      expect(catalogEntry(r.key)!.versions[1].summary).toBe(r.version.summary);
      for (const l of ["he", "it"] as const) expect(catalogContent(r.key, l, 2)).not.toBeNull();
      // Only read-only permissions are added.
      for (const t of r.version.toolsAdded) expect(["knowledge", "read_data"]).toContain(t);
    }
    expect(KEYS).not.toContain("designer");
    // T12/T16: the designer moved to v2 and v3 (RELEASE_T12_DESIGNER_TRACK, profession-core wiring), not by 7D.13-D.
    expect(latestVersion("designer")).toBe(3);
  });

  it("he1, made before versioning and customised: upgraded, the owner's changes kept, rollback exact", async () => {
    fresh();
    atV1("he1", true);
    const rep = getAgent("he1", agentByKey("he1", "reputation")?.id ?? (db().prepare("SELECT id FROM agents WHERE workspace_id='he1' AND name LIKE 'רוני%'").get() as { id: string }).id)!;
    saveAgent("he1", { ...rep, name: "רוני שלנו · ביקורות" }, rep.id);
    const remId = (db().prepare("SELECT id FROM agents WHERE workspace_id='he1' AND name LIKE 'אלה%'").get() as { id: string }).id;
    const rem = getAgent("he1", remId)!;
    saveAgent("he1", { ...rem, instructions: `${rem.instructions}\nתמיד לכתוב בשם העסק ולא בשם הסוכנת.` }, remId);
    const retId = (db().prepare("SELECT id FROM agents WHERE workspace_id='he1' AND name LIKE 'יעל%'").get() as { id: string }).id;
    const ret = getAgent("he1", retId)!;
    saveAgent("he1", { ...ret, tools: ret.tools.filter((t) => t !== "messaging") }, retId);
    db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES ('he1','לא לשלוח הודעות בשבת',0)").run();
    const before = snapshotBusiness("he1");

    const plan = planUpgrade("he1", RELEASE_7D13);
    // Made before versioning: every agent is adopted at its version (creative was already at its 7D.1 v2, coo at
    // its 7D.13-C2 v2, the setter at its 7D.13-D2 v2, seo and the front desk at their 7D.13-P v2: installed at the
    // newest); only the targeted kinds move to 2.
    // T5: cmo and social are installed at their hand-off routing v2 (RELEASE_T5_HANDOFF).
    const elsewhere = new Set(["creative", "coo", ...Object.keys(RELEASE_7D13_BOOKING.targets), ...Object.keys(RELEASE_7D13P.targets), ...Object.keys(RELEASE_T5_HANDOFF.targets)]);
    expect(plan.agents.filter((a) => a.to === 2 && !elsewhere.has(a.key)).map((a) => a.key).sort()).toEqual([...KEYS].sort());
    expect(plan.agents.find((a) => a.key === "coo")).toMatchObject({ from: 2, to: 2 });
    expect(plan.agents.filter((a) => a.to !== 2 || elsewhere.has(a.key)).every((a) => a.to === a.from || a.to === 1 || a.key === "creative")).toBe(true);
    for (const a of plan.agents) expect(a.grantsWaiting).toEqual([]);
    const res = applyUpgrade("he1", RELEASE_7D13, { runId: "7d13-he1" });
    expect(res.upgraded).toBeGreaterThanOrEqual(KEYS.length);
    // Same run again: nothing twice.
    expect(applyUpgrade("he1", RELEASE_7D13, { runId: "7d13-he1" }).upgraded ?? 0).toBe(0);

    const repAfter = getAgent("he1", rep.id)!;
    expect(repAfter.name).toBe("רוני שלנו · ביקורות");
    expect(repAfter.description).not.toMatch(/מרוצים/);
    const remAfter = getAgent("he1", remId)!;
    expect(remAfter.instructions).toContain("תמיד לכתוב בשם העסק ולא בשם הסוכנת.");
    expect(remAfter.tools).toContain("knowledge");
    expect(await toolsOf("he1", remId)).toContain("search_knowledge");
    // The owner's restriction holds: retention gets the service cases, never "messaging" back.
    expect(getAgent("he1", retId)!.tools).not.toContain("messaging");
    expect(deniedTools(retId)).toEqual(["messaging"]);
    const retTools = await toolsOf("he1", retId);
    expect(retTools).toContain("list_service_cases");
    expect(retTools).not.toContain("send_message");
    expect(db().prepare("SELECT count(*) n FROM memories WHERE workspace_id = 'he1'").get()).toEqual({ n: 1 });
    // No routine was switched on.
    expect(db().prepare("SELECT count(*) n FROM routines WHERE workspace_id = 'he1' AND enabled = 1").get()).toEqual({ n: 0 });

    rollbackUpgrade("he1", "7d13-he1");
    expect(snapshotBusiness("he1")).toBe(before);
  });

  it("it1 (other data), versioned, the owner took knowledge from collections: kept away; quality gets read_data; rollback exact", async () => {
    fresh();
    atV1("it1", false);
    const col = getAgent("it1", agentByKey("it1", "collections")!.id)!;
    saveAgent("it1", { ...col, tools: col.tools.filter((t) => t !== "knowledge") }, col.id); // nothing to remove in v1: no-op on tools
    const before = snapshotBusiness("it1");
    applyUpgrade("it1", RELEASE_7D13, { runId: "7d13-it1" });
    for (const k of KEYS) expect(agentByKey("it1", k)!.catalog_version).toBe(2);
    expect(JSON.parse(agentByKey("it1", "quality")!.tools)).toContain("read_data");
    expect(await toolsOf("it1", "quality")).toContain("check_marketing_consent");
    expect(await toolsOf("it1", "collections")).toContain("search_knowledge");
    expect(getAgent("it1", agentByKey("it1", "kb")!.id)!.description).toMatch(/propone/);
    rollbackUpgrade("it1", "7d13-it1");
    expect(snapshotBusiness("it1")).toBe(before);
    expect(await toolsOf("it1", "quality")).not.toContain("check_marketing_consent");
  });

  it("it1: the owner removed knowledge from collections AFTER the upgrade; a second run does not give it back", async () => {
    fresh();
    atV1("it1", false);
    applyUpgrade("it1", RELEASE_7D13, { runId: "a" });
    const col = getAgent("it1", agentByKey("it1", "collections")!.id)!;
    saveAgent("it1", { ...col, tools: col.tools.filter((t) => t !== "knowledge") }, col.id);
    applyUpgrade("it1", RELEASE_7D13, { runId: "b" });
    expect(getAgent("it1", col.id)!.tools).not.toContain("knowledge");
    expect(await toolsOf("it1", "collections")).not.toContain("search_knowledge");
  });
});
