/**
 * 7D.12 industry roles (the 32 template-role cases of 7A, 14 templates): each template on a NEW business
 * (onboarding order: team without its generic front desk, then the template) and on an UPGRADED one
 * (a business that had the template before the team existed). Checked in code, per template:
 *  - one agent answers customers (one front desk), and an old chat link of every widget agent still resolves;
 *  - the shown team size: 30 + the template's agents (no inflation by renames; a custom agent is counted
 *    once, as what it is);
 *  - the template's specialists are reachable by the CEO's chain (CEO -> service head -> specialist), with
 *    their own tools; the receptionist on a customer channel has only customer-safe tools;
 *  - template routines are installed switched off.
 * Scripted model, no network. What the agents answer to the 32 cases needs a real model (fixtures in
 * docs/agents-audit/7d12/agents/matrix.json).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => ({ route: [] as string[], seen: [] as { agent: string; tools: string[] }[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { feature: string; tools: { name: string; run: (x: object) => Promise<string>; inputSchema: { properties: { specialist?: { enum: string[] } } } }[] }) => {
      p.seen.push({ agent: opts.feature.replace(/^agent:/, ""), tools: opts.tools.map((t) => t.name) });
      const del = opts.tools.find((t) => t.name === "delegate_task");
      if (del && p.route[0] && del.inputSchema.properties.specialist!.enum.includes(p.route[0])) await del.run({ specialist: p.route.shift()!, task: "probe" });
      return { appended: [], text: "ok" };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent, listAgents, getAgentByToken, saveAgent } = await import("../modules/agents");
const { frontDeskOf } = await import("../upgrades/frontDesk");
const { TEMPLATES, getTemplate } = await import("../../shared/templates");
const { resetCatalog } = await import("../upgrades/catalog");

function biz(ws: string, locale: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',0)").run(ws, `Demo ${ws}`, locale);
}
beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  setDb(openDb(":memory:"));
});

const CUSTOMER_UNSAFE = ["query_records", "send_message", "decide_pending_message", "delegate_task", "list_pending_messages"];

describe("7D.12 every industry template, new and upgraded business", () => {
  for (const t of TEMPLATES) {
    it(`${t.key}: one front desk, honest count, template roles reachable, routines off`, async () => {
      const n = t.agents.length;
      // New business: the onboarding order.
      biz("new", t.locale);
      installTeam("new", { skipFrontDesk: t.agents.some((a) => a.widget_enabled) });
      installTemplate("new", t.key);
      // Upgraded business: had the template first, the team installed later.
      biz("old", t.locale);
      installTemplate("old", t.key);
      const oldTokens = listAgents("old").map((a) => a.public_token);
      installTeam("old");

      for (const ws of ["new", "old"]) {
        const all = listAgents(ws);
        const widget = all.filter((a) => a.widget_enabled);
        const desk = frontDeskOf(ws)!;
        expect(desk, `${ws}: someone answers customers`).toBeTruthy();
        const tmplDesk = t.agents.find((a) => a.widget_enabled);
        if (tmplDesk) expect(getAgent(ws, desk.id)!.name, `${ws}: the industry receptionist answers`).toBe(tmplDesk.name);
        // Old business: the team's front desk is skipped because a receptionist exists; one widget agent.
        expect(widget.length, `${ws}: one widget agent`).toBe(1);
        // Count: 30 core + the template's agents (31 core minus the generic front desk = 30).
        expect(all.length, `${ws}: count`).toBe(30 + n);
        // Template agents sit in customer service under its head.
        const cxo = all.find((a) => a.catalog_key === "cxo")!;
        for (const a of t.agents) expect(all.find((x) => x.name === a.name)!.parent_id, `${ws}/${a.name} under service head`).toBe(cxo.id);
        // Template routines are off.
        expect(db().prepare("SELECT count(*) AS n FROM routines WHERE workspace_id = ? AND enabled = 1").get(ws)).toEqual({ n: 0 });
      }
      for (const tok of oldTokens) expect(getAgentByToken(tok), "old link still resolves").toBeTruthy();

      // Every template specialist is reachable through CEO -> service head -> it, with its own tools.
      const ceo = listAgents("new").find((a) => a.catalog_key === "ceo")!;
      const cxo = listAgents("new").find((a) => a.catalog_key === "cxo")!;
      for (const a of t.agents) {
        const row = listAgents("new").find((x) => x.name === a.name)!;
        p.route = [cxo.name, row.name];
        p.seen.length = 0;
        await runAgentTurn({ agent: getAgent("new", ceo.id)!, channel: "web", history: [], userText: "probe", byOwner: true } as never);
        const seen = p.seen.find((x) => x.agent === row.id);
        expect(seen, `${t.key}/${a.name} reachable`).toBeTruthy();
        if (a.tools.includes("messaging")) expect(seen!.tools).toContain("send_message");
        if (a.tools.includes("booking")) expect(seen!.tools).toContain("book_appointment");
        if (a.tools.includes("write_data")) expect(seen!.tools).toContain("create_record");
      }
      // The receptionist with a customer: only customer-safe tools, and the hand-off to a person.
      const desk = frontDeskOf("new")!;
      p.seen.length = 0;
      await runAgentTurn({ agent: getAgent("new", desk.id)!, channel: "whatsapp", history: [], userText: "probe", conversationId: "c1", customerContact: "+972501234567" } as never);
      for (const bad of CUSTOMER_UNSAFE) expect(p.seen[0].tools, `${t.key} customer tools`).not.toContain(bad);
      expect(p.seen[0].tools).toContain("handoff_to_human");
    });
  }

  it("renames and a custom agent do not inflate the team: the count is what is really there", () => {
    biz("he1", "he");
    installTeam("he1");
    const before = listAgents("he1").length;
    const a = listAgents("he1").find((x) => x.catalog_key === "copywriter")!;
    db().prepare("UPDATE agents SET name = 'נועה · קופי' WHERE id = ?").run(a.id);
    expect(listAgents("he1").length).toBe(before);
    saveAgent("he1", { name: "סוכן שלי", role: "specialist", parent_id: listAgents("he1").find((x) => x.catalog_key === "cmo")!.id, description: "", instructions: "", tools: ["knowledge"] } as never);
    const all = listAgents("he1");
    expect(all.length).toBe(before + 1);
    // The custom agent is not a catalog member: it is identified as the business's own.
    expect(all.filter((x) => x.catalog_key).length).toBe(31);
    expect(getTemplate("he-beauty")).toBeTruthy();
  });
});
