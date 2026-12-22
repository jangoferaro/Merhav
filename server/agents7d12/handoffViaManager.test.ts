// Agents upgrade: written for the tool lists before the craft layer (colleagues only in the marketing circle); AGENT_CRAFT=off keeps them. The
// on-behaviour (any colleague, same limits in code) is proven in server/profession/craft/team.test.ts.
process.env.AGENT_CRAFT = "off";
/**
 * 7D.12, the 17 historical 7A "peer_handoff" cases: no permission is added. A specialist outside the
 * design/creative/copy/brand/social group cannot hand work to a colleague itself; the safe path is the
 * manager. This proves, with a scripted model, that the path exists in code and keeps its limits:
 *  - email-d: the CEO has Michal (marketing) draft, then has Ben (operations, quality) review that draft;
 *  - care-d / collections: the CEO hands a double-charge complaint to service and the check to collections;
 *  - the specialist itself has no tool to reach another department (no delegate_task, no ask_teammate);
 *  - a request cannot fan out past MAX_DELEGATIONS; the system-written results of the specialist's
 *    actions (a draft waiting for approval) reach the CEO whatever the specialist writes.
 * Whether a real model chooses this path is NOT shown here (needs real model).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type T = { name: string; run: (x: object) => Promise<string>; inputSchema: { properties: { specialist?: { enum: string[] } } } };
const s = vi.hoisted(() => ({ plans: [] as string[][], route: [] as string[], seen: [] as { agent: string; tools: string[]; task: string }[], ceoGot: [] as string[], ceo: "" }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { feature: string; tools: T[]; history: { content: unknown }[] }) => {
      const agent = opts.feature.replace(/^agent:/, "");
      const task = String(opts.history.at(-1)?.content ?? "");
      s.seen.push({ agent, tools: opts.tools.map((t) => t.name), task });
      const del = opts.tools.find((t) => t.name === "delegate_task");
      if (agent === s.ceo && del) {
        let carry = "";
        for (const plan of s.plans) {
          s.route = plan.slice(1);
          const out = await del.run({ specialist: plan[0], task: `${carry ? `Review this draft: ${carry}` : "Prepare a December newsletter draft"}` });
          s.ceoGot.push(out);
          carry = out.split("\n")[0];
        }
        return { appended: [], text: "summary" };
      }
      if (del && s.route[0] && del.inputSchema.properties.specialist!.enum.includes(s.route[0])) {
        const next = s.route.shift()!;
        return { appended: [], text: await del.run({ specialist: next, task }) };
      }
      const send = opts.tools.find((t) => t.name === "send_message");
      if (send) await send.run({ channel: "whatsapp", to: "+972501234567", body: "ניוזלטר דצמבר: 20% הנחה על טיפולי פנים" });
      return { appended: [], text: `DRAFT by ${agent}: ניוזלטר דצמבר` };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent, MAX_DELEGATIONS } = await import("../modules/agents");
const { resetCatalog } = await import("../upgrades/catalog");

const id = (ws: string, key: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;
const nm = (ws: string, key: string) => getAgent(ws, id(ws, key))!.name;

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','business',0), ('it1','Salone Demo','it','business',0)").run();
  installTeam("he1");
  installTeam("it1");
  s.seen.length = 0;
  s.ceoGot.length = 0;
});

async function ceoRuns(ws: string, plans: string[][]) {
  s.ceo = id(ws, "ceo");
  s.plans = plans.map((p) => p.map((k) => nm(ws, k)));
  await runAgentTurn({ agent: getAgent(ws, s.ceo)!, channel: "web", history: [], userText: "go", byOwner: true } as never);
}

describe("7D.12 hand-off between departments goes through the manager, safely", () => {
  it("email-d: a draft from marketing reaches quality in operations, via the CEO (he)", async () => {
    await ceoRuns("he1", [["cmo", "email"], ["coo", "quality"]]);
    const q = s.seen.find((x) => x.agent === id("he1", "quality"))!;
    expect(q.task).toContain("Review this draft");
    expect(q.task).toContain(`DRAFT by ${id("he1", "email")}`);
    // The draft the specialist queued is reported up as system data, not as the model's words.
    expect(s.ceoGot[0]).toMatch(/System-verified action results/);
    expect(s.ceoGot[0]).toMatch(/PENDING_APPROVAL.*message\.send|message\.send.*PENDING_APPROVAL/);
    // The specialists themselves cannot reach another department.
    for (const k of ["email", "quality"]) expect(s.seen.find((x) => x.agent === id("he1", k))!.tools).not.toContain("delegate_task");
    expect(s.seen.find((x) => x.agent === id("he1", "email"))!.tools).not.toContain("ask_teammate");
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'he1' AND status = 'pending'").get()).toEqual({ n: 1 });
  });

  it("care-d with other data: complaint to service, the charge check to collections; nothing sent (it)", async () => {
    await ceoRuns("it1", [["cxo", "care"], ["coo", "collections"]]);
    expect(s.seen.some((x) => x.agent === id("it1", "care"))).toBe(true);
    expect(s.seen.some((x) => x.agent === id("it1", "collections"))).toBe(true);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'it1' AND status = 'sent'").get()).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'he1'").get()).toEqual({ n: 0 });
  });

  it("a request cannot fan out past the limit", async () => {
    await ceoRuns("he1", [["cmo", "email"], ["coo", "quality"], ["cso", "proposals"], ["cxo", "kb"]]);
    expect(MAX_DELEGATIONS).toBe(6);
    expect(s.ceoGot.at(-1)).toMatch(/^Not done: this request already handed out 6 tasks/);
    expect(s.seen.some((x) => x.agent === id("he1", "kb"))).toBe(false);
  });
});
