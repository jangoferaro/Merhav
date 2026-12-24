/**
 * Owner's request (studio integration): when the owner takes the design permission away from the designer (Tamar, he;
 * Giada, it), the design toolkit goes with it (and the photography knowledge, the other knowledge tool that is design
 * work for her): not offered, not in her system prompt, and a call with the tool's name is refused even if the model
 * invents it. Other agents keep the same toolkit for their own advice, writing and critique. Giving the permission
 * back brings it back. All in ONE existing conversation that continues across turns, through the real agent turn and
 * the real tool loop, with a scripted model (no key, no network, $0). Both switches on (DESIGN_TOOLKIT, SHOTS_KNOWLEDGE).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Block = { type: string; name?: string; id?: string; tool_use_id?: string; content?: unknown; is_error?: boolean; text?: string };
type Params = { system?: unknown; tools?: { name: string }[]; messages: { role: string; content: string | Block[] }[] };

const { ENV } = await import("../env");
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../db");
const { llm } = await import("../llm");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent, saveAgent, findOrCreateConversation, loadHistory, appendMessages } = await import("../modules/agents");
const { resetCatalog } = await import("../upgrades/catalog");
const { resetSharedRules } = await import("../upgrades/coreRules");
const B = await import("../modules/economy/budget");
const { deniedTools } = await import("../precedence");
const { kitTool } = await import("../profession/designkit/agent");

// ------------------------------------------------------------------ the scripted model: one call per step, recorded
const seen: { tools: string[]; system: string }[] = [];
let plan: { name: string; input: object }[] = [];
let results: Block[] = [];
function install() {
  const client = llm() as unknown as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
  const stream = (p: Params) => {
    seen.push({ tools: (p.tools ?? []).map((t) => t.name), system: JSON.stringify(p.system ?? "") });
    const last = p.messages.at(-1);
    if (Array.isArray(last?.content)) for (const b of last.content) if (b.type === "tool_result") results.push(b);
    const next = plan.shift();
    const content = next ? [{ type: "tool_use", id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name: next.name, input: next.input }] : [{ type: "text", text: "ok" }];
    const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const msg = { id: "scripted", type: "message", role: "assistant", model: "scripted", content, stop_reason: next ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  const create = async () => ({ id: "scripted", type: "message", role: "assistant", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
  for (const t of [client.messages, client.beta.messages]) Object.assign(t, { stream, create });
}

const ENVS = { DESIGN_TOOLKIT: process.env.DESIGN_TOOLKIT, SHOTS_KNOWLEDGE: process.env.SHOTS_KNOWLEDGE };
beforeAll(() => {
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, business_description) VALUES (?,?,?,'business',0,?,?)");
  ins.run("perm-he", "סטודיו חומר ונהר", "he", JSON.stringify({ services: [{ name: "סדנת אובניים", price: "₪260" }] }), "סטודיו קרמיקה");
  ins.run("perm-it", "Pastificio Corte Rovere", "it", JSON.stringify({ services: [{ name: "Corso di tortellini", price: "45 €" }] }), "Pastificio");
  for (const ws of ["perm-he", "perm-it"]) {
    installTeam(ws);
    B.setCap("business_month", ws, 5);
  }
  process.env.DESIGN_TOOLKIT = "apply";
  process.env.SHOTS_KNOWLEDGE = "on";
  install();
});
afterAll(() => {
  for (const [k, v] of Object.entries(ENVS)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
});

const agentOf = (ws: string, key: string) => getAgent(ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id)!;
/** One owner turn in the given conversation: the history loaded from it, the new messages appended (as the chat route). */
async function turn(ws: string, key: string, conv: string, text: string, steps: { name: string; input: object }[]) {
  seen.length = 0;
  results = [];
  plan = [...steps];
  const res = (await runAgentTurn({ agent: agentOf(ws, key), channel: "web", history: loadHistory(conv), userText: text, byOwner: true } as never)) as unknown as { appended: never[] };
  appendMessages(conv, res.appended);
  return { offered: seen[0]?.tools ?? [], system: seen[0]?.system ?? "", results: results.slice() };
}
const setDesign = (ws: string, key: string, on: boolean) => {
  const a = agentOf(ws, key);
  const tools = on ? [...new Set([...a.tools, "design"])] : a.tools.filter((t) => t !== "design");
  saveAgent(ws, { name: a.name, role: a.role, parent_id: a.parent_id ?? undefined, description: a.description, instructions: a.instructions, tools, rules: a.rules, widget_enabled: !!a.widget_enabled, greeting: a.greeting } as never, a.id);
};
const text = (b: Block) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content));

for (const [ws, who] of [["perm-he", "Tamar"], ["perm-it", "Giada"]] as const) {
  describe(`${ws} (${who}): design permission revoked and restored in one continuing conversation`, () => {
    let conv = "";
    it("turn 1, permission held: design_toolkit and shot_knowledge are offered and run", async () => {
      const des = agentOf(ws, "designer");
      expect(des.tools).toContain("design");
      conv = findOrCreateConversation(ws, des.id, "agent", "web", "", "perm");
      const t = await turn(ws, "designer", conv, "turn 1", [{ name: "design_toolkit", input: { task: "copy" } }]);
      expect(t.offered).toEqual(expect.arrayContaining(["design_toolkit", "shot_knowledge", "compose_layers"]));
      expect(t.system).toMatch(/Design toolkit/);
      expect(t.results).toHaveLength(1);
      expect(t.results[0].is_error).toBeFalsy();
      expect(text(t.results[0])).not.toMatch(/Not available|Unknown tool/);
    });

    it("the owner takes design away: the next turn of the SAME conversation has no toolkit, no note, and a direct call is refused", async () => {
      setDesign(ws, "designer", false);
      expect(deniedTools(agentOf(ws, "designer").id)).toContain("design");
      const before = loadHistory(conv).length;
      const t = await turn(ws, "designer", conv, "turn 2", [
        { name: "design_toolkit", input: { task: "still" } },
        { name: "shot_knowledge", input: { task: "choose" } },
      ]);
      expect(before).toBeGreaterThan(0); // the conversation continues
      expect(t.offered).not.toContain("design_toolkit");
      expect(t.offered).not.toContain("shot_knowledge");
      expect(t.offered).not.toContain("compose_layers"); // the design permission's own tools, as before
      expect(t.system).not.toMatch(/Design toolkit|Photography craft/);
      expect(t.results).toHaveLength(2);
      for (const r of t.results) {
        expect(r.is_error).toBe(true);
        expect(text(r)).toMatch(/Unknown tool/);
      }
    });

    it("a toolkit tool object kept from before the revoke refuses when it runs (checked at run time too)", async () => {
      const stale = kitTool(ws, "designer", agentOf(ws, "designer").id)!;
      expect(await stale.run({ task: "copy" } as never)).toMatch(/^Not available: the owner took the design permission away/);
    });

    it("other agents keep their own toolkit (advice, writing, critique), even one whose own design grant was taken away", async () => {
      for (const key of ["cmo", "copywriter", "ads"]) {
        const c = findOrCreateConversation(ws, agentOf(ws, key).id, "agent", "web", "", `perm-${key}`);
        const t = await turn(ws, key, c, "check this line", [{ name: "design_toolkit", input: { task: "check_copy", text: "Una riga di prova" } }]);
        expect(t.offered, key).toContain("design_toolkit");
        expect(t.results[0].is_error, key).toBeFalsy();
        expect(text(t.results[0]), key).not.toMatch(/Not available|Unknown tool/);
      }
      // The CMO given design and then losing it: its critique/copy toolkit is its role's, not the design grant's.
      setDesign(ws, "cmo", true);
      setDesign(ws, "cmo", false);
      expect(deniedTools(agentOf(ws, "cmo").id)).toContain("design");
      const c = findOrCreateConversation(ws, agentOf(ws, "cmo").id, "agent", "web", "", "perm-cmo");
      const t = await turn(ws, "cmo", c, "critique", [{ name: "design_toolkit", input: { task: "critique" } }]);
      expect(t.offered).toContain("design_toolkit");
      expect(t.results[0].is_error).toBeFalsy();
      setDesign(ws, "cmo", true); // leave the CMO with nothing denied
    });

    it("the owner gives design back: the next turn of the same conversation has the toolkit again, and it runs", async () => {
      setDesign(ws, "designer", true);
      expect(deniedTools(agentOf(ws, "designer").id)).not.toContain("design");
      const t = await turn(ws, "designer", conv, "turn 3", [{ name: "design_toolkit", input: { task: "critique" } }]);
      expect(t.offered).toEqual(expect.arrayContaining(["design_toolkit", "shot_knowledge", "compose_layers"]));
      expect(t.system).toMatch(/Design toolkit/);
      expect(t.results[0].is_error).toBeFalsy();
      expect(text(t.results[0])).not.toMatch(/Not available|Unknown tool/);
      // one conversation all along: three owner turns in its history
      const owner = loadHistory(conv).filter((m) => m.role === "user" && typeof m.content === "string" && /^turn \d/.test(m.content));
      expect(owner.length).toBeGreaterThanOrEqual(3);
    });
  });
}
