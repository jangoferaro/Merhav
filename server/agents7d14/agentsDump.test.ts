/**
 * 7D.14-T4: what every agent of the CURRENT catalog really receives at run time (31 team roles x he/it and the
 * 32 industry-template roles), measured on the real installers and the real turn code. The model is replaced by
 * a probe (no network, no money): it records the tool names, the model id and the system prompt of each call.
 * Paths: the owner talking to the agent directly, a customer channel (agents that answer customers), a routine
 * (agents that have one). With T4_DUMP_OUT=<file> the measured rows are written for
 * docs/agents-audit/7d14/T4 (scripts/studio-lab/phase7d14/T4/build_agents.py builds AGENTS.md from them).
 * Level of what this proves: code-proof of WIRING only (which tools and context reach the agent). It says
 * nothing about whether a real model chooses the right tool.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";

type Seen = { tools: string[]; model: string; system: string; webSearch: boolean };
const probe = vi.hoisted(() => ({ calls: [] as Seen[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (o: { system: string; model: string; webSearch?: boolean; tools: { name: string }[] }) => {
      probe.calls.push({ tools: o.tools.map((t) => t.name), model: o.model, system: o.system, webSearch: !!o.webSearch });
      return { appended: [], text: "ok" };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent, listAgents } = await import("../modules/agents");
const { addMemory } = await import("../modules/memory");
const { TEAM_HE } = await import("../../shared/team/he");
const { TEAM_IT } = await import("../../shared/team/it");
const { TEMPLATES } = await import("../../shared/templates");
const { resetCatalog, latestVersion, catalogEntry } = await import("../upgrades/catalog");
const { resetSharedRules } = await import("../upgrades/coreRules");

const PROFILE = "PROFILE-MARK-T4";
const MEMORY = "MEMORY-MARK-T4";

type Row = {
  id: string;
  kind: "role" | "industry";
  market: "he" | "it";
  key: string;
  template: string | null;
  name: string;
  description: string;
  instructions: string;
  version: number;
  latestVersion: number;
  versions: { version: number; summary: string; date: string; demo: boolean }[];
  webSearch: boolean;
  toolKeys: string[];
  widget: boolean;
  routines: { name: string; prompt: string }[];
  ownerTools: string[];
  customerTools: string[] | null;
  routineTools: string[] | null;
  model: { owner: string; customer: string | null };
  context: { profile: boolean; memory: boolean };
};
const rows: Row[] = [];

async function turn(ws: string, agentId: string, channel: string, extra: Record<string, unknown> = {}) {
  probe.calls.length = 0;
  await runAgentTurn({ agent: getAgent(ws, agentId)!, channel, history: [], userText: "probe", ...extra } as never);
  return probe.calls[0];
}

async function record(ws: string, market: "he" | "it", kind: Row["kind"], template: string | null) {
  for (const a of listAgents(ws) as { id: string; catalog_key: string; name: string; description: string; instructions: string; tools: string[]; widget_enabled: number | boolean }[]) {
    const r = db().prepare("SELECT catalog_version AS v FROM agents WHERE id = ?").get(a.id) as { v: number };
    const routines = db().prepare("SELECT name, prompt FROM routines WHERE workspace_id = ? AND agent_id = ?").all(ws, a.id) as { name: string; prompt: string }[];
    const owner = await turn(ws, a.id, "web", { byOwner: true });
    const customer = a.widget_enabled ? await turn(ws, a.id, "widget", { conversationId: `c-${ws}-${a.id}` }) : null;
    const routine = routines.length ? await turn(ws, a.id, "routine") : null;
    rows.push({
      id: kind === "role" ? `role.${a.catalog_key}.${market}` : a.catalog_key,
      kind,
      market,
      key: a.catalog_key,
      template,
      name: a.name,
      description: a.description,
      instructions: a.instructions,
      version: r.v,
      latestVersion: latestVersion(a.catalog_key),
      versions: (catalogEntry(a.catalog_key)?.versions ?? []).map((v) => ({ version: v.version, summary: v.summary, date: v.date, demo: !!v.demo })),
      webSearch: owner.webSearch,
      toolKeys: a.tools,
      widget: !!a.widget_enabled,
      routines,
      ownerTools: owner.tools,
      customerTools: customer?.tools ?? null,
      routineTools: routine?.tools ?? null,
      model: { owner: owner.model, customer: customer?.model ?? null },
      context: { profile: owner.system.includes(PROFILE), memory: owner.system.includes(MEMORY) },
    });
  }
}

beforeAll(async () => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'business',0,?)");
  const profile = JSON.stringify({ services: [{ name: "Service", price: "200", duration: "45", notes: "" }], hours: PROFILE });
  for (const m of ["he", "it"] as const) {
    ins.run(`${m}1`, `demo ${m}`, m, profile);
    installTeam(`${m}1`);
    addMemory(`${m}1`, MEMORY);
    await record(`${m}1`, m, "role", null);
  }
  // Industry roles: each template alone (the manual path), so its own agents are measured. In onboarding
  // order a template's receptionist maps onto the team's front desk (7D.13-P); that is noted in the report.
  for (const t of TEMPLATES) {
    const ws = `t-${t.key}`;
    ins.run(ws, t.key, t.locale, profile);
    addMemory(ws, MEMORY);
    installTemplate(ws, t.key);
    await record(ws, t.locale as "he" | "it", "industry", t.key);
  }
  if (process.env.T4_DUMP_OUT) fs.writeFileSync(process.env.T4_DUMP_OUT, JSON.stringify({ measuredBy: "server/agents7d14/agentsDump.test.ts", rows }, null, 1));
}, 180_000);

describe("7D.14-T4 runtime reach of every agent (31 x he/it + industry roles) [code-proof of wiring]", () => {
  it("31 team roles per market and 32 industry roles", () => {
    expect(TEAM_HE.members.length).toBe(31);
    expect(TEAM_IT.members.length).toBe(31);
    expect(rows.filter((r) => r.kind === "role" && r.market === "he")).toHaveLength(31);
    expect(rows.filter((r) => r.kind === "role" && r.market === "it")).toHaveLength(31);
    expect(rows.filter((r) => r.kind === "industry")).toHaveLength(32);
  });
  it("every agent is installed at the newest catalog version", () => {
    for (const r of rows) expect(r.version, r.id).toBe(r.latestVersion);
  });
  it("every agent receives the business profile and the owner's standing preferences", () => {
    for (const r of rows) expect(r.context, r.id).toEqual({ profile: true, memory: true });
  });
  it("customer channels never get back-office tools", () => {
    for (const r of rows.filter((x) => x.customerTools))
      for (const bad of ["query_records", "send_message", "decide_pending_message", "delegate_task", "list_service_cases", "list_appointments", "check_marketing_consent", "record_payment", "send_payment_reminder", "list_stays", "prepare_stay_message"])
        expect(r.customerTools, `${r.id} customer chat`).not.toContain(bad);
  });
});
