/**
 * 7D.12 agents acceptance: what every agent of the real catalog can actually reach at run time, in both
 * markets, on every path the product offers (the owner's direct chat, a task handed down by the CEO
 * through the department head, a routine, a customer channel). The model is scripted: it only records
 * the tools, the model and the context it was given, and follows a fixed delegation route. No network,
 * no paid calls. With REACH_OUT=<file> the measured table is written for docs/agents-audit/7d12/agents.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";

type Seen = { ws: string; agentId: string; channel: string; depth: number; tools: string[]; model: string; webSearch: boolean; system: string };
const probe = vi.hoisted(() => ({ calls: [] as Seen[], route: [] as string[] }));

vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { workspaceId: string; feature: string; system: string; model: string; webSearch?: boolean; tools: { name: string; run: (x: object) => Promise<string>; inputSchema: { properties: { specialist?: { enum: string[] } } } }[] }) => {
      probe.calls.push({ ws: opts.workspaceId, agentId: opts.feature.replace(/^agent:/, ""), channel: "", depth: 0, tools: opts.tools.map((t) => t.name), model: opts.model, webSearch: !!opts.webSearch, system: opts.system });
      const del = opts.tools.find((t) => t.name === "delegate_task");
      const next = probe.route[0];
      if (del && next && del.inputSchema.properties.specialist!.enum.includes(next)) {
        probe.route.shift();
        await del.run({ specialist: next, task: "probe task" });
      }
      return { appended: [], text: "ok" };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent, listAgents } = await import("../modules/agents");
const { buildTools } = await import("../modules/tools");
const { addMemory } = await import("../modules/memory");
const { TEAM_HE } = await import("../../shared/team/he");
const { TEAM_IT } = await import("../../shared/team/it");
const { TOOL_KEYS } = await import("../../shared/tools");
const { resetCatalog } = await import("../upgrades/catalog");
const { resetSharedRules } = await import("../upgrades/coreRules");

const MARK = { he: { profile: "PROFILE-MARK-HE", memory: "MEMORY-MARK-HE" }, it: { profile: "PROFILE-MARK-IT", memory: "MEMORY-MARK-IT" } } as const;

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  const profile = (m: string) => JSON.stringify({ services: [{ name: "Service", price: "200", duration: "45", notes: "" }], hours: m, paymentMethods: "bit", reviewLink: "https://g.example/r" });
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('he1','מספרת הדגמה','he','business',0,?), ('it1','Salone Demo','it','business',0,?)")
    .run(profile(MARK.he.profile), profile(MARK.it.profile));
  installTeam("he1");
  installTeam("it1");
  addMemory("he1", MARK.he.memory);
  addMemory("it1", MARK.it.memory);
}

const byKey = (ws: string, key: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;

async function turn(ws: string, key: string, channel: string, opts: Record<string, unknown> = {}) {
  probe.calls.length = 0;
  const agent = getAgent(ws, byKey(ws, key))!;
  await runAgentTurn({ agent, channel, history: [], userText: "probe", ...opts } as never);
  return probe.calls.slice();
}

/** A task handed down by the CEO: CEO -> head -> specialist (or CEO -> head). Returns the target's view. */
async function viaChain(ws: string, key: string) {
  const team = ws === "he1" ? TEAM_HE : TEAM_IT;
  const m = team.members.find((x) => x.key === key)!;
  const chain: string[] = [];
  for (let k: string | null = m.key; k && k !== "ceo"; k = team.members.find((x) => x.key === k)!.reportsTo) chain.unshift(k);
  probe.route = chain.map((k) => getAgent(ws, byKey(ws, k))!.name);
  probe.calls.length = 0;
  await runAgentTurn({ agent: getAgent(ws, byKey(ws, "ceo"))!, channel: "web", history: [], userText: "probe", byOwner: true } as never);
  const target = byKey(ws, key);
  return probe.calls.find((c) => c.agentId === target);
}

type Row = {
  market: string;
  key: string;
  name: string;
  toolKeys: string[];
  systemTools: string[];
  direct: string[];
  directByOwner: string[];
  chain: string[] | null;
  routine: string[] | null;
  customer: string[] | null;
  onlyDirect: string[];
  context: { profile: boolean; memory: boolean; sharedRules: boolean; otherBusinessLeak: boolean };
  model: { direct: string; chain: string | null; customer: string | null };
};
const rows: Row[] = [];

beforeAll(async () => {
  fresh();
  for (const ws of ["he1", "it1"] as const) {
    const team = ws === "he1" ? TEAM_HE : TEAM_IT;
    const loc = ws === "he1" ? "he" : "it";
    const other = ws === "he1" ? MARK.it : MARK.he;
    const routineKeys = new Set(team.routines.map((r) => r.member));
    for (const m of team.members) {
      const a = getAgent(ws, byKey(ws, m.key))!;
      const direct = (await turn(ws, m.key, "web"))[0];
      const directByOwner = (await turn(ws, m.key, "web", { byOwner: true }))[0];
      const chain = m.key === "ceo" ? null : await viaChain(ws, m.key);
      const routine = routineKeys.has(m.key) ? (await turn(ws, m.key, "routine"))[0] : null;
      const customer = a.widget_enabled ? (await turn(ws, m.key, "widget", { conversationId: `c-${ws}-${m.key}` }))[0] : null;
      const systemTools = [...new Set(buildTools(ws, a.tools, "probe", undefined, true).map((t) => t.name))];
      const reach = chain ?? directByOwner;
      rows.push({
        market: loc,
        key: m.key,
        name: a.name,
        toolKeys: a.tools,
        systemTools,
        direct: direct.tools,
        directByOwner: directByOwner.tools,
        chain: chain?.tools ?? null,
        routine: routine?.tools ?? null,
        customer: customer?.tools ?? null,
        onlyDirect: directByOwner.tools.filter((t) => !reach.tools.includes(t)),
        context: {
          profile: reach.system.includes(MARK[loc].profile),
          memory: reach.system.includes(MARK[loc].memory),
          sharedRules: /Rules you must always follow/.test(reach.system),
          otherBusinessLeak: [direct, directByOwner, chain, routine, customer].some((c) => c && (c.system.includes(other.profile) || c.system.includes(other.memory))),
        },
        model: { direct: directByOwner.model, chain: chain?.model ?? null, customer: customer?.model ?? null },
      });
    }
  }
  if (process.env.REACH_OUT) fs.writeFileSync(process.env.REACH_OUT, JSON.stringify({ toolKeys: TOOL_KEYS, rows }, null, 1));
}, 120_000);

describe("7D.12 runtime reach of every catalog agent (he + it)", () => {
  it("the installed team is the 31-member catalog in both markets", () => {
    expect(TEAM_HE.members.length).toBe(31);
    expect(TEAM_IT.members.length).toBe(31);
    expect(listAgents("he1").length).toBe(31);
    expect(listAgents("it1").length).toBe(31);
    expect(rows.length).toBe(62);
  });

  it("every agent reached by the CEO's chain gets the tools of its own permission keys", () => {
    for (const r of rows.filter((x) => x.chain)) {
      for (const t of r.systemTools.filter((n) => !["issue_receipt", "list_review_replies", "publish_review_reply", "skip_review_reply"].includes(n)))
        expect(r.chain, `${r.market}/${r.key} misses ${t} when the CEO hands it a task`).toContain(t);
    }
  });

  it("the same agent has the same own tools when the owner talks to it directly and through the CEO (specialists)", () => {
    for (const r of rows.filter((x) => x.chain && x.key !== "ceo")) {
      const own = (l: string[]) => l.filter((t) => t !== "delegate_task" && t !== "ask_teammate").sort();
      expect(own(r.chain!), `${r.market}/${r.key}`).toEqual(own(r.directByOwner));
    }
  });

  it("every agent receives the business profile, the owner's preferences and the shared rules, and nothing of the other business", () => {
    for (const r of rows) {
      expect(r.context.profile, `${r.market}/${r.key} profile`).toBe(true);
      expect(r.context.memory, `${r.market}/${r.key} memory`).toBe(true);
      expect(r.context.sharedRules, `${r.market}/${r.key} shared rules`).toBe(true);
      expect(r.context.otherBusinessLeak, `${r.market}/${r.key} leak`).toBe(false);
    }
  });

  it("the customer channel gives only customer-safe tools to the front desk", () => {
    const fd = rows.filter((r) => r.customer);
    expect(fd.map((r) => r.market + "/" + r.key).sort()).toEqual(["he/frontdesk", "it/frontdesk"]);
    for (const r of fd) {
      for (const bad of ["query_records", "send_message", "decide_pending_message", "delegate_task", "update_business_info"]) expect(r.customer).not.toContain(bad);
      expect(r.customer).toContain("handoff_to_human");
    }
  });
});
