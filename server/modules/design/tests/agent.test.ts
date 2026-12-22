// Agents upgrade: written for the tool lists before the craft layer (colleagues only in the marketing circle); AGENT_CRAFT=off keeps them. The
// on-behaviour (any colleague, same limits in code) is proven in server/profession/craft/team.test.ts.
process.env.AGENT_CRAFT = "off";
/**
 * 7D.2: the designer in the team (he/it), its arrival in an existing business by upgrade, the chain
 * Maya -> Gal -> designer, and controlled collaboration between colleagues (ask_teammate).
 * The model is SCRIPTED (fake SDK): this proves the wiring and the code's limits, not a real model's taste.
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../../../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../../../regression-agents/fakeSdk");
const { db } = await import("../../../db");
const { ENV } = await import("../../../env");
const { installTeam } = await import("../../team");
const { getAgent, runAgentTurn, specialistsOf, peersOf, MAX_DELEGATIONS } = await import("../../agents");
const { planUpgrade, applyUpgrade, rollbackUpgrade } = await import("../../../upgrades/engine");
const { DESIGNER_RELEASE } = await import("../../../upgrades/releases");
const { fresh, agentByKey } = await import("../../../upgrades/tests/setup");
const { TEAM_HE } = await import("../../../../shared/team/he");
const { TEAM_IT } = await import("../../../../shared/team/it");

(ENV as { market?: unknown }).market = null;
type Block = { type: string; name?: string; id?: string; input?: unknown; text?: string };
const toolNames = (i = 0) => calls[i].tools?.map((t) => t.name) ?? [];

for (const ws of ["he1", "it1"] as const) {
  const loc = ws === "he1" ? "he" : "it";
  const team = loc === "he" ? TEAM_HE : TEAM_IT;
  describe(`[${loc}] the designer`, () => {
    it("is a member of marketing under the marketing head, with a human name, and new teams get it", () => {
      const m = team.members.find((x) => x.key === "designer")!;
      expect(m).toMatchObject({ department: "marketing", reportsTo: "cmo", tools: ["knowledge", "studio", "design"] });
      expect((m as { person?: string }).person).toBe(loc === "he" ? "תמר" : "Giada");
      fresh();
      installTeam(ws);
      const d = agentByKey(ws, "designer")!;
      const cmo = agentByKey(ws, "cmo")!;
      expect(d).toBeTruthy();
      expect(specialistsOf(ws, cmo.id).map((a) => a.id)).toContain(d.id);
    });

    it("joins an existing business by upgrade: studio waits for the owner, nothing else changes; rollback removes it", () => {
      fresh();
      installTeam(ws);
      db().prepare("DELETE FROM agents WHERE workspace_id = ? AND catalog_key = 'designer'").run(ws);
      const before = db().prepare("SELECT id, name, instructions, tools FROM agents WHERE workspace_id = ? ORDER BY id").all(ws);
      const plan = planUpgrade(ws, DESIGNER_RELEASE);
      const add = plan.adds.find((a) => a.key === "designer")!;
      expect(add.status).toBe("add");
      expect(add.grantsWaiting).toEqual(["studio"]);
      const res = applyUpgrade(ws, DESIGNER_RELEASE, { runId: `designer-${ws}` });
      expect(res.added).toBe(1);
      const d = agentByKey(ws, "designer")!;
      expect(JSON.parse(db().prepare("SELECT tools FROM agents WHERE id = ?").get(d.id)!.tools as string)).toEqual(["knowledge", "design"]);
      const others = db().prepare("SELECT id, name, instructions, tools FROM agents WHERE workspace_id = ? AND id != ? ORDER BY id").all(ws, d.id);
      expect(others).toEqual(before);
      // Applying twice adds nothing twice.
      expect(applyUpgrade(ws, DESIGNER_RELEASE, { runId: `designer-${ws}` }).status).toBe("already_applied");
      rollbackUpgrade(ws, `designer-${ws}`);
      expect(agentByKey(ws, "designer")).toBeFalsy();
    });

    it("Maya -> Gal -> designer: the head can hand it work; at depth 2 it cannot delegate but can ask a colleague", async () => {
      fresh();
      installTeam(ws);
      const cmo = getAgent(ws, agentByKey(ws, "cmo")!.id)!;
      const d = getAgent(ws, agentByKey(ws, "designer")!.id)!;
      setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
      await runAgentTurn({ agent: cmo, channel: "web", history: [], userText: "x", depth: 1 });
      const delegate = calls[0].tools?.find((t) => t.name === "delegate_task") as unknown as { input_schema: { properties: { specialist: { enum: string[] } } } };
      expect(delegate.input_schema.properties.specialist.enum).toContain(d.name);
      setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
      await runAgentTurn({ agent: d, channel: "web", history: [], userText: "x", depth: 2 });
      expect(toolNames()).not.toContain("delegate_task");
      expect(toolNames()).toEqual(expect.arrayContaining(["ask_teammate", "recall_design_knowledge", "propose_directions", "render_still", "critique_design"]));
      // Colleagues: siblings in marketing of the allowed kinds only. Not the head, not another department.
      const peers = peersOf(ws, d).map((a) => a.catalog_key);
      expect(peers.sort()).toEqual(["brand", "copywriter", "creative", "social"]);
    });

    it("ask_teammate: the colleague answers once, without delegating or asking further (no loops)", async () => {
      fresh();
      installTeam(ws);
      const d = getAgent(ws, agentByKey(ws, "designer")!.id)!;
      const creative = getAgent(ws, agentByKey(ws, "creative")!.id)!;
      let n = 0;
      setBrain((req) => {
        n++;
        // The colleague's run is the one offered no ask_teammate (the code removes it in a peer run).
        const isPeer = !(req.tools ?? []).some((t) => t.name === "ask_teammate");
        if (isPeer) return { stop_reason: "end_turn", content: [{ type: "text", text: "IDEA: steam as a clock" }] };
        const results = JSON.stringify(req.messages).match(/tool_result/g)?.length ?? 0;
        if (results >= 3) return { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] };
        return { stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${n}`, name: "ask_teammate", input: { teammate: creative.name, request: "the idea for the morning post" } } as Block] };
      });
      const out = await runAgentTurn({ agent: d, channel: "web", history: [], userText: "a morning post", depth: 2 });
      expect(out.text).toBe("done");
      const peerRuns = calls.filter((c) => !(c.tools ?? []).some((t) => t.name === "ask_teammate"));
      // Asked twice by the model, run once: the second ask is refused in code.
      expect(peerRuns).toHaveLength(1);
      expect(peerRuns[0].tools?.map((t) => t.name) ?? []).not.toContain("delegate_task");
      const replies = JSON.stringify(calls.at(-1)!.messages);
      expect(replies).toContain("IDEA: steam as a clock");
      expect(replies).toContain("already answered in this task");
      expect(MAX_DELEGATIONS).toBeGreaterThan(0);
    });
  });
}
