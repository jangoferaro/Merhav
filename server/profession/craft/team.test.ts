/**
 * Agents upgrade: the professional stance, colleagues across departments and the CEO's view of the team, with the
 * switch on (default) and off. The model is SCRIPTED (fake SDK): this proves the wiring, not a real model's judgement.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../../regression-agents/fakeSdk");
const { db, now } = await import("../../db");
const { ENV } = await import("../../env");
const { installTeam } = await import("../../modules/team");
const { runAgentTurn, peersOf, listAgents } = await import("../../modules/agents");
const { fresh } = await import("../../upgrades/tests/setup");
const agentByKey = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key);
const { teamOverview } = await import("./teamView");

(ENV as { market?: unknown }).market = null;
const ok = () => setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
const toolNames = () => calls[0].tools?.map((t) => t.name) ?? [];
const system = () => JSON.stringify(calls[0].system);

describe("agents upgrade: team work", () => {
  afterEach(() => { delete process.env.AGENT_CRAFT; });

  for (const ws of ["he1", "it1"] as const) {
    it(`${ws}: owner channels get the professional stance; customers never do`, async () => {
      fresh(); installTeam(ws); ok();
      await runAgentTurn({ agent: agentByKey(ws, "copywriter")!, channel: "web", history: [], userText: "x", depth: 1 });
      expect(system()).toMatch(/not an order-taker/);
      expect(system()).toMatch(/Your craft/);
      ok();
      await runAgentTurn({ agent: agentByKey(ws, "frontdesk")!, channel: "widget", history: [], userText: "x", depth: 0 } as never);
      expect(calls.length).toBe(1);
      expect(system()).toMatch(/Your craft/);
      expect(system()).not.toMatch(/not an order-taker/);
    });

    it(`${ws}: every member can ask any colleague, across departments; the CEO is never asked; off: the marketing circle`, () => {
      fresh(); installTeam(ws);
      const care = agentByKey(ws, "care")!;
      const peers = peersOf(ws, care).map((a) => a.catalog_key);
      expect(peers).toEqual(expect.arrayContaining(["collections", "kb", "copywriter", "frontdesk"]));
      expect(peers).not.toContain("ceo");
      expect(peers).not.toContain("care");
      expect(peersOf(ws, agentByKey(ws, "ceo")!)).toEqual([]);
      process.env.AGENT_CRAFT = "off";
      expect(peersOf(ws, care)).toEqual([]);
      expect(peersOf(ws, agentByKey(ws, "designer")!).map((a) => a.catalog_key).sort()).toEqual(["brand", "copywriter", "creative", "social"]);
    });

    it(`${ws}: a colleague asked across departments answers once and cannot hand work on`, async () => {
      fresh(); installTeam(ws);
      const care = agentByKey(ws, "care")!;
      const col = agentByKey(ws, "collections")!;
      let n = 0;
      setBrain((req) => {
        n++;
        if (n === 1) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "ask_teammate", input: { teammate: col.name, request: "מה מצב התשלום של דנה?" } }] };
        if (n === 2) {
          const names = (req.tools ?? []).map((t) => t.name);
          expect(names).not.toContain("ask_teammate");
          expect(names).not.toContain("delegate_task");
          return { stop_reason: "end_turn", content: [{ type: "text", text: "שולם חלקית" }] };
        }
        return { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] };
      });
      const r = await runAgentTurn({ agent: care, channel: "web", history: [], userText: "x", depth: 1 });
      expect(n).toBe(3);
      expect(r.text).toBe("done");
      const act = db().prepare("SELECT COUNT(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'delegation'").get(ws) as { n: number };
      expect(act.n).toBe(1);
    });

    it(`${ws}: the CEO, with the owner, sees the team; off or not the owner: no such tool`, async () => {
      fresh(); installTeam(ws); ok();
      const ceo = agentByKey(ws, "ceo")!;
      await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: "x", depth: 0, byOwner: true } as never);
      expect(toolNames()).toContain("team_overview");
      ok();
      await runAgentTurn({ agent: agentByKey(ws, "cmo")!, channel: "web", history: [], userText: "x", depth: 0, byOwner: true } as never);
      expect(toolNames()).not.toContain("team_overview");
      process.env.AGENT_CRAFT = "off"; ok();
      await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: "x", depth: 0, byOwner: true } as never);
      expect(toolNames()).not.toContain("team_overview");
    });

    it(`${ws}: the overview comes from the records: direct talks, hand-offs, failures, drafts waiting`, () => {
      fresh(); installTeam(ws);
      const ceo = agentByKey(ws, "ceo")!;
      const copy = agentByKey(ws, "copywriter")!;
      const t = now();
      db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('cv1', ?, ?, 'agent', 'web', '', 'פוסט לחנוכה', ?, ?)").run(ws, copy.id, t, t);
      db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('cv2', ?, ?, 'agent', 'widget', '', 'לקוח', ?, ?)").run(ws, copy.id, t, t);
      db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('cv1', 'user', 'x', ?)").run(t);
      db().prepare("INSERT INTO activity (workspace_id, agent_id, kind, summary, created_at) VALUES (?, ?, 'delegation', 'גל → עדי', ?)").run(ws, copy.id, t);
      db().prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, body, created_at) VALUES (?, ?, 'whatsapp', 'x', 'y', ?)").run(ws, copy.id, t);
      const o = teamOverview(ws, ceo.id);
      expect(o).toContain(`${copy.name} (web, "פוסט לחנוכה"), 1 messages`);
      expect(o).not.toContain("widget");
      expect(o).toContain("גל → עדי");
      expect(o).toContain(`${copy.name}: 1 (whatsapp)`);
      expect(o).not.toContain("recipient");
    });
  }
  it("measured fixes (lab, 2026-12-22): no assumed facts, a handoff is required and names the limits, simple design stays simple", async () => {
    fresh(); installTeam("he1"); ok();
    await runAgentTurn({ agent: agentByKey("he1", "ceo")!, channel: "web", history: [], userText: "x", depth: 0, byOwner: true } as never);
    expect(system()).toMatch(/is asked, never assumed/);
    expect(system()).toMatch(/Promise only what can really happen/);
    const del = calls[0].tools?.find((t) => t.name === "delegate_task") as unknown as { input_schema: { required: string[]; properties: { context: { description: string } } } };
    expect(del.input_schema.required).toContain("context");
    expect(del.input_schema.properties.context.description).toMatch(/NOT confirmed/);
    process.env.AGENT_CRAFT = "off"; ok();
    await runAgentTurn({ agent: agentByKey("he1", "ceo")!, channel: "web", history: [], userText: "x", depth: 0, byOwner: true } as never);
    const off = calls[0].tools?.find((t) => t.name === "delegate_task") as unknown as { input_schema: { required: string[] } };
    expect(off.input_schema.required).toEqual(["specialist", "task"]);
    const { craftFor } = await import("./index");
    expect(craftFor("he", "designer")!.method.join(" ")).toMatch(/בכלי התוכן הרגיל/);
    expect(craftFor("it", "designer")!.method.join(" ")).toMatch(/strumento contenuti normale/);
  });
});
