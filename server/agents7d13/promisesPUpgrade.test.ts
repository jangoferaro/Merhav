/**
 * 7D.13-P: existing businesses reach seo v2 and frontdesk v2 only through RELEASE_7D13P ("7d13-promises"),
 * with the owner's changes kept and an exact rollback. Two old businesses with different data:
 *   he1  team made before versioning (adopted by evidence); the owner renamed seo and added a line of their
 *        own to the front desk;
 *   it1  versioned team at version 1; the owner took "blog" away from seo.
 * Level: code-proof (real installer, real engine, real tool building; the model is scripted).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { saveAgent, getAgent, runAgentTurn } = await import("../modules/agents");
const { catalogContent, latestVersion } = await import("../upgrades/catalog");
const { applyUpgrade, planUpgrade, rollbackUpgrade } = await import("../upgrades/engine");
const { RELEASE_7D13P, RELEASES_7D13P } = await import("../upgrades/releases");
const { pick } = await import("../upgrades/merge");
const { deniedTools } = await import("../precedence");
const { fresh, makeLegacy, snapshotBusiness, agentByKey } = await import("../upgrades/tests/setup");

const KEYS = Object.keys(RELEASE_7D13P.targets);
const loc = (ws: string) => (ws === "he1" ? "he" : "it");
function toV1(ws: string) {
  for (const k of KEYS) {
    const a = agentByKey(ws, k)!;
    const v1 = catalogContent(k, loc(ws), 1)!;
    db().prepare("UPDATE agents SET description = ?, instructions = ?, tools = ?, catalog_version = 1 WHERE id = ?").run(v1.description, v1.instructions, JSON.stringify(v1.tools), a.id);
    db().prepare("UPDATE agent_base SET version = 1, base = ? WHERE agent_id = ?").run(JSON.stringify(pick(v1)), a.id);
  }
}
const toolsOf = async (ws: string, id: string) => {
  calls.length = 0;
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  await runAgentTurn({ agent: getAgent(ws, id)!, channel: "web", history: [], userText: "task", depth: 1 } as never);
  return calls[0].tools?.map((t) => t.name) ?? [];
};

beforeEach(() => fresh());

describe("7D.13-P release on old businesses", () => {
  it("seo and frontdesk at version 2 in both markets, instructions only; copywriter, social and the designer untouched", () => {
    expect(RELEASE_7D13P.targets).toEqual({ seo: 2, frontdesk: 2 });
    for (const r of RELEASES_7D13P) {
      expect(latestVersion(r.key)).toBe(2);
      expect(r.version.toolsAdded).toEqual([]);
      expect(r.version.toolsRemoved).toEqual([]);
      for (const l of ["he", "it"] as const) {
        const [v1, v2] = [catalogContent(r.key, l, 1)!, catalogContent(r.key, l, 2)!];
        expect(v2.tools).toEqual(v1.tools);
        expect(v2.instructions.startsWith(v1.instructions)).toBe(true);
        expect({ ...v2, instructions: "" }).toEqual({ ...v1, instructions: "" });
      }
    }
    expect(latestVersion("copywriter")).toBe(1);
    // T12/T16: the designer moved to v2 and v3 (RELEASE_T12_DESIGNER_TRACK), not by 7D.13-P.
    expect(latestVersion("designer")).toBe(3);
    // T5: social moved to v2 for the hand-off routing (RELEASE_T5_HANDOFF), not by 7D.13-P.
    expect(RELEASES_7D13P.some((r) => r.key === "social")).toBe(false);
  });

  it("he1 (legacy): the renamed seo and the front desk's own line kept, the new lines arrive where nobody wrote, rollback exact", async () => {
    installTeam("he1");
    toV1("he1");
    makeLegacy("he1");
    const seoId = (db().prepare("SELECT id FROM agents WHERE workspace_id = 'he1' AND instructions = ?").get(catalogContent("seo", "he", 1)!.instructions) as { id: string }).id;
    const seo = getAgent("he1", seoId)!;
    saveAgent("he1", { ...seo, name: "התוכן שלנו" }, seoId);
    const fdId = (db().prepare("SELECT id FROM agents WHERE workspace_id = 'he1' AND widget_enabled = 1").get() as { id: string }).id;
    const fd = getAgent("he1", fdId)!;
    saveAgent("he1", { ...fd, instructions: `${fd.instructions}\nבשבת לא קובעים תורים.` }, fdId);
    const before = snapshotBusiness("he1");

    const plan = planUpgrade("he1", RELEASE_7D13P);
    for (const a of plan.agents) expect(a.grantsWaiting).toEqual([]);
    expect(plan.agents.filter((a) => a.from === 1 && a.to === 2).map((a) => a.key).sort()).toEqual(["frontdesk", "seo"]);
    applyUpgrade("he1", RELEASE_7D13P, { runId: "p-he1" });
    expect(applyUpgrade("he1", RELEASE_7D13P, { runId: "p-he1" }).upgraded ?? 0).toBe(0);

    const seoAfter = getAgent("he1", seoId)!;
    expect(seoAfter.name).toBe("התוכן שלנו");
    expect(seoAfter.instructions).toContain("write_blog_post");
    const fdAfter = getAgent("he1", fdId)!;
    expect(fdAfter.instructions).toContain("בשבת לא קובעים תורים.");
    expect(fdAfter.instructions).not.toContain("add_services"); // both changed: the owner's text stays, a person reviews
    expect(plan.agents.find((a) => a.key === "frontdesk")!.conflicts).toContain("instructions");
    expect(db().prepare("SELECT count(*) n FROM routines WHERE workspace_id = 'he1' AND enabled = 1").get()).toEqual({ n: 0 });

    rollbackUpgrade("he1", "p-he1");
    expect(snapshotBusiness("he1")).toBe(before);
  });

  it("it1 (versioned): blog taken away from seo stays away; the front desk takes the new line; rollback exact", async () => {
    installTeam("it1");
    toV1("it1");
    const seo = getAgent("it1", agentByKey("it1", "seo")!.id)!;
    saveAgent("it1", { ...seo, tools: seo.tools.filter((t) => t !== "blog") }, seo.id);
    const before = snapshotBusiness("it1");

    applyUpgrade("it1", RELEASE_7D13P, { runId: "p-it1" });
    for (const k of KEYS) expect(agentByKey("it1", k)!.catalog_version).toBe(2);
    const seoAfter = getAgent("it1", seo.id)!;
    expect(seoAfter.tools).not.toContain("blog");
    expect(deniedTools(seo.id)).toEqual(["blog"]);
    expect(await toolsOf("it1", seo.id)).not.toContain("write_blog_post");
    expect(getAgent("it1", agentByKey("it1", "frontdesk")!.id)!.instructions).toContain("join_waitlist");

    rollbackUpgrade("it1", "p-it1");
    expect(snapshotBusiness("it1")).toBe(before);
  });
});
