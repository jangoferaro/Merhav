/**
 * 7D.13-C2: existing businesses reach the ledger-wired agents only through the release (RELEASE_7D13C2),
 * with the owner's changes kept and an exact rollback. Three old businesses, different data each:
 *   it1  team, already on the 7D.13-D release; the owner renamed the coo and added a line to collections;
 *   he1  team made before versioning (all at version 1); the owner took "messaging" from collections;
 *   template businesses (he-freelancer, it-professional) at version 1; the owner added a rule to the payment role.
 * Level: code-proof (real installers, engine, tool building; the model is scripted).
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { saveAgent, getAgent, runAgentTurn } = await import("../modules/agents");
const { catalogContent, latestVersion, templateKeys } = await import("../upgrades/catalog");
const { applyUpgrade, planUpgrade, rollbackUpgrade } = await import("../upgrades/engine");
const { RELEASE_7D13, RELEASE_7D13C2, RELEASES_7D13C2, PAYMENT_TEMPLATE_ROLES } = await import("../upgrades/releases");
const { pick } = await import("../upgrades/merge");
const { getTemplate } = await import("../../shared/templates");
const { fresh, makeLegacy, snapshotBusiness, agentByKey } = await import("../upgrades/tests/setup");

const loc = (ws: string) => (ws === "it1" ? "it" : "he");
function atVersion(ws: string, keys: string[], v: number) {
  for (const k of keys) {
    const c = catalogContent(k, loc(ws), v)!;
    const a = agentByKey(ws, k)!;
    db().prepare("UPDATE agents SET description = ?, instructions = ?, tools = ?, catalog_version = ? WHERE id = ?").run(c.description, c.instructions, JSON.stringify(c.tools), v, a.id);
    db().prepare("UPDATE agent_base SET version = ?, base = ? WHERE agent_id = ?").run(v, JSON.stringify(pick(c)), a.id);
  }
}
const run = async (ws: string, id: string, channel = "web") => {
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  await runAgentTurn({ agent: getAgent(ws, id)!, channel, history: [], userText: "task", depth: 1 } as never);
  return { names: calls[0].tools?.map((t) => t.name) ?? [], system: calls[0].system ?? "" };
};
const OWNER_MONEY = ["record_payment", "refund_payment", "credit_payment", "write_off_payment"];

describe("7D.13-C2 release (payments ledger) on old businesses", () => {
  it("catalog: coo 2, collections 3, the 6 payment roles 2; no tool added or removed; the designer untouched", () => {
    expect(RELEASE_7D13C2.targets).toEqual({ coo: 2, collections: 3, ...Object.fromEntries(PAYMENT_TEMPLATE_ROLES.map((k) => [k, 2])) });
    for (const r of RELEASES_7D13C2) {
      expect(latestVersion(r.key)).toBe(RELEASE_7D13C2.targets[r.key]);
      expect(r.version.toolsAdded).toEqual([]);
      expect(r.version.toolsRemoved).toEqual([]);
      const before = r.version.compat.markets.map((l) => catalogContent(r.key, l, RELEASE_7D13C2.targets[r.key] - 1)!);
      const after = r.version.compat.markets.map((l) => catalogContent(r.key, l, RELEASE_7D13C2.targets[r.key])!);
      after.forEach((c, i) => {
        expect(c.tools).toEqual(before[i].tools);
        expect(c.instructions.startsWith(before[i].instructions)).toBe(true);
      });
    }
    expect(Object.keys(RELEASE_7D13C2.targets)).not.toContain("designer");
    // T12/T16: the designer moved to v2 and v3 (RELEASE_T12_DESIGNER_TRACK), not by 7D.13-C2.
    expect(latestVersion("designer")).toBe(3);
  });

  it("it1, on the 7D.13-D release, customised: upgraded, edits kept, run twice = once, rollback exact", async () => {
    fresh();
    installTeam("it1");
    atVersion("it1", ["coo"], 1);
    atVersion("it1", ["collections"], 2);
    const coo = getAgent("it1", agentByKey("it1", "coo")!.id)!;
    saveAgent("it1", { ...coo, name: "Giorgio · Amministrazione" }, coo.id);
    const col = getAgent("it1", agentByKey("it1", "collections")!.id)!;
    saveAgent("it1", { ...col, rules: `${col.rules}\nFirma sempre con il nome dello studio.` }, col.id);
    const before = snapshotBusiness("it1");

    const plan = planUpgrade("it1", RELEASE_7D13C2);
    expect(plan.agents.filter((a) => a.from !== a.to).map((a) => [a.key, a.from, a.to]).sort()).toEqual([["collections", 2, 3], ["coo", 1, 2]]);
    for (const a of plan.agents) expect(a.grantsWaiting).toEqual([]);
    applyUpgrade("it1", RELEASE_7D13C2, { runId: "c2-it1" });
    expect(applyUpgrade("it1", RELEASE_7D13C2, { runId: "c2-it1" }).upgraded ?? 0).toBe(0);

    expect(getAgent("it1", coo.id)!.name).toBe("Giorgio · Amministrazione");
    const colAfter = getAgent("it1", col.id)!;
    expect(colAfter.rules).toContain("Firma sempre con il nome dello studio.");
    expect(colAfter.instructions).toContain("send_payment_reminder");
    const t = await run("it1", col.id, "routine");
    expect(t.names).toContain("send_payment_reminder");
    expect(t.system).toContain("send_payment_reminder");
    for (const n of OWNER_MONEY) expect(t.names).not.toContain(n);
    expect((await run("it1", coo.id)).system).toContain("payments_summary");

    rollbackUpgrade("it1", "c2-it1");
    expect(snapshotBusiness("it1")).toBe(before);
  });

  it("he1: the owner rewrote collections' instructions: a conflict, the owner's text stays word for word (a person reviews it)", () => {
    fresh();
    installTeam("he1");
    atVersion("he1", ["collections"], 2);
    const col = getAgent("he1", agentByKey("he1", "collections")!.id)!;
    const own = `${col.instructions}\nלא לשלוח תזכורות בחגים.`;
    saveAgent("he1", { ...col, instructions: own }, col.id);
    const before = snapshotBusiness("he1");
    const plan = planUpgrade("he1", RELEASE_7D13C2).agents.find((a) => a.key === "collections")!;
    expect(plan.conflicts).toEqual(["instructions"]);
    applyUpgrade("he1", RELEASE_7D13C2, { runId: "c2-he1-own" });
    expect(getAgent("he1", col.id)!.instructions).toBe(own);
    rollbackUpgrade("he1", "c2-he1-own");
    expect(snapshotBusiness("he1")).toBe(before);
  });

  it("he1, made before versioning (all at 1), the owner took messaging from collections: kept away; both releases in a row; rollback exact", async () => {
    fresh();
    installTeam("he1");
    atVersion("he1", [...Object.keys(RELEASE_7D13.targets), "coo"], 1);
    const col = getAgent("he1", agentByKey("he1", "collections")!.id)!;
    saveAgent("he1", { ...col, tools: col.tools.filter((x) => x !== "messaging") }, col.id);
    makeLegacy("he1");
    const before = snapshotBusiness("he1");

    applyUpgrade("he1", RELEASE_7D13, { runId: "d-he1" });
    applyUpgrade("he1", RELEASE_7D13C2, { runId: "c2-he1" });
    const after = getAgent("he1", col.id)!;
    expect(after.instructions).toContain("list_open_balances");
    expect(after.tools).not.toContain("messaging");
    const t = await run("he1", col.id);
    expect(t.names).toContain("list_open_balances");
    expect(t.names).not.toContain("send_payment_reminder");

    rollbackUpgrade("he1", "c2-he1");
    rollbackUpgrade("he1", "d-he1");
    expect(snapshotBusiness("he1")).toBe(before);
  });

  it.each([
    ["he1", "he-freelancer", "לחתום תמיד בשם הסטודיו."],
    ["it1", "it-professional", "Mai scrivere dopo le 20."],
  ] as const)("%s template %s at version 1, the owner added a rule: upgraded, rule kept, rollback exact", async (ws, tpl, rule) => {
    fresh();
    installTemplate(ws, tpl);
    const key = templateKeys(getTemplate(tpl)!)[1];
    atVersion(ws, [key], 1);
    const a = getAgent(ws, agentByKey(ws, key)!.id)!;
    saveAgent(ws, { ...a, rules: `${a.rules}\n${rule}` }, a.id);
    const before = snapshotBusiness(ws);

    const plan = planUpgrade(ws, RELEASE_7D13C2);
    expect(plan.agents.filter((p) => p.from !== p.to).map((p) => p.key)).toEqual([key]);
    applyUpgrade(ws, RELEASE_7D13C2, { runId: `c2-${tpl}` });
    const up = getAgent(ws, a.id)!;
    expect(up.rules).toContain(rule);
    expect(up.instructions).toContain("get_payment_balance");
    expect(agentByKey(ws, key)!.catalog_version).toBe(2);

    rollbackUpgrade(ws, `c2-${tpl}`);
    expect(snapshotBusiness(ws)).toBe(before);
  });
});
