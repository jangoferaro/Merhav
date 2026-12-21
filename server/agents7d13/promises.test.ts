/**
 * 7D.13-D: what the product says each agent does, against what the agent can really do, on a NEW business
 * (it gets the newest catalog version) in both markets. Each case below failed on aa2109d:
 *  - landing and team screen promised 30 agents; the catalog installs 31;
 *  - the Hebrew landing and the Hebrew reputation agent promised review requests "from satisfied customers"
 *    (review gating, against Google's policy; the code asks everyone);
 *  - kb promised to keep the business brain "updated" with no tool that writes it (it can only propose);
 *  - quality promised to check marketing consent with no access to any consent data;
 *  - reminders promised "what to bring" with no access to the business documents (7A reminders-b);
 *  - collections promised the payment method "from the business's information" with no document search (7A collections-c);
 *  - the service head could not see the hand-offs and service cases it is responsible for (7A cxo-e), and
 *    retention could not see an open complaint before inviting a customer back.
 * Level: code-proof (the tools each agent is given on the real run path; the model is scripted).
 */
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { resetCatalog } = await import("../upgrades/catalog");
const { TEAM_HE } = await import("../../shared/team/he");
const { TEAM_IT } = await import("../../shared/team/it");

const read = (p: string) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const agentOf = (ws: string, key: string) => {
  const r = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string };
  return getAgent(ws, r.id)!;
};
/** The tools the agent is given when its manager hands it a task (depth 1), and in a routine. */
async function toolsOf(ws: string, key: string, channel = "web") {
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  await runAgentTurn({ agent: agentOf(ws, key), channel, history: [], userText: "task", depth: 1 } as never);
  return calls[0].tools?.map((t) => t.name) ?? [];
}

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','business',0), ('it1','Salone Demo','it','business',0)").run();
  installTeam("he1");
  installTeam("it1");
});

describe("7D.13-D promise texts match the product", () => {
  it("the team size promised on the landing pages and the team screen is the number installed", () => {
    expect(TEAM_HE.members.length).toBe(TEAM_IT.members.length);
    const n = TEAM_HE.members.length;
    expect(db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = 'he1'").get()).toEqual({ n });
    expect(read("client/src/pages/Landing.tsx")).toContain(`${n} סוכנים`);
    expect(read("client/src/pages/LandingIt.tsx")).toContain(`${n} assistenti`);
    const line = (f: string) => read(f).split("\n").find((x) => x.includes('"aiteam.text"')) ?? "";
    expect(line("shared/i18n/he.ts")).toContain(` ${n} סוכנים`);
    expect(line("shared/i18n/it.ts")).toContain(` ${n} assistenti`);
    for (const f of ["client/src/pages/Landing.tsx", "client/src/pages/LandingIt.tsx", "shared/i18n/he.ts", "shared/i18n/it.ts"]) expect(read(f)).not.toMatch(/\b30 (סוכנים|assistenti)/);
  });

  it("no promise of review requests only from satisfied customers (landing and the reputation agent, he and it)", () => {
    expect(read("client/src/pages/Landing.tsx")).not.toMatch(/ביקורת[^"]*מלקוחות מרוצים/);
    for (const ws of ["he1", "it1"]) expect(agentOf(ws, "reputation").description).not.toMatch(/מרוצים|soddisfatti/);
  });

  it("kb does not promise to update the brain it cannot write; it proposes for the owner (he, it)", async () => {
    for (const ws of ["he1", "it1"]) {
      const tools = await toolsOf(ws, "kb");
      expect(tools).not.toContain("update_business_info");
      expect(tools).not.toContain("create_record");
      expect(agentOf(ws, "kb").description).not.toMatch(/מעודכן|aggiornato/);
      expect(agentOf(ws, "kb").description).toMatch(/מציע|propone/);
    }
  });
});

describe("7D.13-D every promise has a capability behind it", () => {
  it.each(["he1", "it1"])("quality checks marketing consent with a real consent check (%s)", async (ws) => {
    expect(agentOf(ws, "quality").description).toMatch(/הסכמה|consenso/);
    expect(await toolsOf(ws, "quality")).toContain("check_marketing_consent");
  });

  it.each(["he1", "it1"])("email checks consent before a campaign (%s)", async (ws) => {
    expect(await toolsOf(ws, "email")).toContain("check_marketing_consent");
  });

  it.each(["he1", "it1"])("reminders reach the business documents for what to bring, in a task and in the routine (%s)", async (ws) => {
    expect(await toolsOf(ws, "reminders")).toContain("search_knowledge");
    expect(await toolsOf(ws, "reminders", "routine")).toContain("search_knowledge");
  });

  it.each(["he1", "it1"])("collections reach the business documents for the payment method (%s)", async (ws) => {
    expect(await toolsOf(ws, "collections")).toContain("search_knowledge");
  });

  it.each(["he1", "it1"])("the service head and retention see the open service cases (%s)", async (ws) => {
    expect(await toolsOf(ws, "cxo")).toContain("list_service_cases");
    expect(await toolsOf(ws, "retention")).toContain("list_service_cases");
    expect(await toolsOf(ws, "care")).toContain("list_service_cases");
  });

  it.each(["he1", "it1"])("reminders, reputation and the analyst see the appointments they promise to work from (%s)", async (ws) => {
    // reminders: "find tomorrow's appointments"; reputation: "customers who got the service"; analyst: "bookings, cancellations".
    for (const k of ["reminders", "reputation", "analyst"]) expect(await toolsOf(ws, k)).toContain("list_appointments");
    expect(await toolsOf(ws, "reminders", "routine")).toContain("list_appointments");
  });

  it("customers never get the new reading tools (site chat, he and it)", async () => {
    for (const ws of ["he1", "it1"]) {
      const fd = agentOf(ws, "frontdesk");
      setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
      await runAgentTurn({ agent: fd, channel: "widget", history: [], userText: "hi", conversationId: "c1" } as never);
      const names = calls[0].tools?.map((t) => t.name) ?? [];
      expect(names).not.toContain("list_service_cases");
      expect(names).not.toContain("check_marketing_consent");
      expect(names).not.toContain("list_appointments");
    }
  });
});
