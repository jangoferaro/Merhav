/**
 * 7D.17 N2, through the real agent loop with a fake model (no network, no money; proves what the model is GIVEN,
 * not what a real model writes):
 *  - the front desk on WhatsApp calls handoff_to_human while no notice can get through: the tool result the model
 *    reads next says saved + notice failed + "not known whether anyone has seen it", and does not ask for a phone
 *    number (the channel has it);
 *  - an owner-side agent reads list_service_cases: the tool definition and the result carry the six states, the
 *    unknown ones as unknown, and never "nobody has it".
 * he and it, the whole installed team of a dummy business.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";

vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => false) }));

const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("../economy7d14/capture");

type Req = { tools?: { name: string; description: string }[]; messages: { role: string; content: unknown }[] };
let sink: Record<string, unknown>[] = [];
let script: (p: Req, n: number) => Record<string, unknown> = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel((p, n) => script(p as unknown as Req, n));
});

const callTool = (name: string, input: object) => (p: Req) =>
  p.messages.some((m) => Array.isArray(m.content) && (m.content as { type: string }[]).some((b) => b.type === "tool_result"))
    ? { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }
    : { content: [{ type: "tool_use", id: "t1", name, input }], stop_reason: "tool_use" };
const toolResultIn = (p: Req) => {
  for (const m of p.messages) if (Array.isArray(m.content)) for (const b of m.content as { type: string; content?: unknown }[]) if (b.type === "tool_result") return typeof b.content === "string" ? b.content : JSON.stringify(b.content);
  return "";
};

async function business(market: "he" | "it", id: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES (?,?,?,?,0,'')").run(id, market === "he" ? "סטודיו הדגמה" : "Studio Demo", market, "business");
  const { installTeam } = await import("../modules/team");
  installTeam(id);
  const { listAgents } = await import("../modules/agents");
  return listAgents(id);
}

describe.each([
  ["he", "+972521119001", "אני רוצה לדבר עם מישהו, אני ממש כועסת"],
  ["it", "+393471119002", "Voglio parlare con una persona, sono molto arrabbiata"],
] as const)("7D.17 N2 fake-model turns (%s)", (market, phone, text) => {
  it("front desk on WhatsApp: the hand-off result says saved, notice failed, seen unknown, and does not ask for the number", async () => {
    const agents = await business(market, `fd_${market}`);
    const desk = agents.find((a) => a.widget_enabled)!;
    const { runAgentTurn, findOrCreateConversation } = await import("../modules/agents");
    const conv = findOrCreateConversation(desk.workspace_id, desk.id, "agent", "whatsapp", `whatsapp:${phone}`, text);
    script = callTool("handoff_to_human", { reason: market === "he" ? "לקוחה כועסת מבקשת נציג" : "cliente arrabbiata chiede una persona", summary: text });
    sink.length = 0;
    await runAgentTurn({ agent: desk, channel: "whatsapp", history: [], userText: text, conversationId: conv, customerContact: phone });
    expect(sink.length).toBe(2);
    const result = toolResultIn(sink[1] as unknown as Req);
    expect(result).toMatch(/saved in the team's inbox/);
    expect(result).toMatch(/not known whether anyone has seen it/);
    expect(result).not.toMatch(/ask for one/);
    expect(result).toMatch(/WhatsApp number is already known/);
    expect(db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv)).toEqual({ mode: "human" });
  }, 60_000);

  it("owner side: list_service_cases definition and result carry the states; unknown stays unknown", async () => {
    const ws = `fd_${market}`;
    const { listAgents, runAgentTurn } = await import("../modules/agents");
    // An owner-side agent that has the tool (the service head; the CEO when it has it).
    const withTool: string[] = [];
    script = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
    for (const a of listAgents(ws).filter((x) => !x.widget_enabled)) {
      sink.length = 0;
      await runAgentTurn({ agent: a, channel: a.parent_id ? "routine" : "web", history: [], userText: "x", byOwner: !a.parent_id });
      if (((sink[0] as unknown as Req).tools ?? []).some((t) => t.name === "list_service_cases")) withTool.push(a.id);
    }
    expect(withTool.length).toBeGreaterThan(0);
    const agent = listAgents(ws).find((a) => a.id === withTool[0])!;
    script = callTool("list_service_cases", { state: "open" });
    sink.length = 0;
    await runAgentTurn({ agent, channel: agent.parent_id ? "routine" : "web", history: [], userText: market === "he" ? "מה מצב הפניות?" : "Com'è la situazione delle richieste?", byOwner: !agent.parent_id });
    const def = (sink[0] as unknown as Req).tools!.find((t) => t.name === "list_service_cases")!;
    expect(def.description).not.toMatch(/nobody has it/);
    expect(def.description).toMatch(/never report it as happened or as not happened/);
    const out = JSON.parse(toolResultIn(sink[1] as unknown as Req).replace(/^[^{]*/, "")) as { cases: { record: Record<string, string> }[] };
    expect(out.cases).toHaveLength(1);
    expect(out.cases[0].record).toEqual({ request_saved: "yes", owner_notice: "failed", owner_notice_retry: "retrying", seen_by_team: "unknown", in_handling: "unknown", customer_answer: "none_recorded" });
  }, 60_000);
});
