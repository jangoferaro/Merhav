/**
 * 7D.12 flow 5: a marketing brief through Maya / Chiara (CEO -> head of marketing -> creative) versus the
 * owner asking the specialist directly. Routing, permissions and state only, with a SCRIPTED model
 * (regression-agents/fakeSdk) and a stand-in render engine: this proves the wiring and the code's
 * guarantees, not what a real model chooses. The studio/design engines are not touched.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evidence } from "./evidence";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { saveAgent, getAgent, runAgentTurn } = await import("../modules/agents");
const { setEngines, listProductions, getProduction } = await import("../modules/studio/production");
const { ownerProductionTools } = await import("../modules/studio/productionTools");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");

(ENV as { market?: unknown }).market = null;
type Tool = { name: string; run: (x: object) => Promise<string> };
const OWNER_ONLY = ["approve_piece", "decide_piece", "send_piece_to_my_whatsapp", "export_piece", "picture_spend"];
let made = 0;
let failRender = false;

beforeEach(() => {
  fresh();
  made = 0;
  failRender = false;
  setEngines({
    async copyPiece(w, b) {
      if (failRender) throw new Error("render engine unavailable (mock)");
      made++;
      const id = `m${made}`;
      db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,0)").run(id, w, "image", `${id}.png`, "image/png", 1, "t", "c", "{}");
      return { mediaIds: [id], text: `${b.request}` };
    },
  });
});

const setup = (ws: "he1" | "it1") => {
  const loc = ws === "he1" ? "he" : "it";
  installTeam(ws);
  db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: loc === "he" ? "תספורת" : "Taglio", price: loc === "he" ? "220 ₪" : "€45" }] }), ws);
  return {
    ceo: getAgent(ws, agentByKey(ws, "ceo")!.id)!,
    cmo: getAgent(ws, agentByKey(ws, "cmo")!.id)!,
    creative: getAgent(ws, agentByKey(ws, "creative")!.id)!,
    price: loc === "he" ? "220 ₪" : "€45",
    service: loc === "he" ? "תספורת" : "Taglio",
  };
};

describe.each(["he1", "it1"] as const)("flow 5 marketing brief (%s)", (ws) => {
  it("5a via the CEO and directly: the specialist has the same making tools, no owner-only tool on either path, and a permission the owner removed stays removed", async () => {
    const { ceo, cmo, creative, service, price } = setup(ws);
    // The owner took one permission away from the creative (through the agent editor).
    saveAgent(ws, { ...creative, tools: creative.tools.filter((t) => t !== "knowledge") }, creative.id);
    const piece = { request: `${service} ${price}`, format: "post", concept: "demo" };
    const seen: Record<string, string[]> = {};
    setBrain((req) => {
      const sys = req.system ?? "";
      const who = sys.includes(`You are "${creative.name}"`) ? "creative" : sys.includes(`You are "${cmo.name}"`) ? "cmo" : "ceo";
      seen[who] ??= req.tools?.map((t) => t.name) ?? [];
      const msgs = JSON.stringify(req.messages);
      const use = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
      if (who === "ceo" && !msgs.includes("tool_result")) return use("d1", "delegate_task", { specialist: cmo.name, task: `post, ${price}` });
      if (who === "cmo" && !msgs.includes("tool_result")) return use("d2", "delegate_task", { specialist: creative.name, task: `post, ${price}` });
      if (who === "creative" && !msgs.includes("tool_result")) return use("p1", "produce_piece", piece);
      return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
    });
    await runAgentTurn({ agent: getAgent(ws, ceo.id)!, channel: "web", history: [], userText: "make a post", byOwner: true });
    const viaChain = seen.creative;
    // Directly: the owner opens the creative's chat.
    setBrain((req) => ((seen.direct ??= req.tools?.map((t) => t.name) ?? []), { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
    await runAgentTurn({ agent: getAgent(ws, creative.id)!, channel: "web", history: [], userText: "make a post", byOwner: true });
    const direct = seen.direct;
    evidence(`f5-${ws}-5a-paths`, { viaChain, direct, ceo: seen.ceo, cmo: seen.cmo, productions: listProductions(ws).map((p) => ({ id: p.id, status: p.status })) });
    const making = (l: string[]) => l.filter((t) => !["delegate_task", "ask_teammate"].includes(t)).sort();
    expect(making(direct)).toEqual(making(viaChain));
    for (const t of OWNER_ONLY) {
      expect(viaChain).not.toContain(t);
      expect(direct).not.toContain(t);
      expect(seen.cmo).not.toContain(t);
    }
    expect(seen.ceo).toContain("approve_piece");
    expect(viaChain).not.toContain("search_knowledge");
    expect(direct).not.toContain("search_knowledge");
    // One piece, checked against the price list, waiting for the owner; nothing sent.
    const list = listProductions(ws);
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("in_review");
  });

  it("5b the owner refuses: the refused piece can't be approved, sent or exported afterwards", async () => {
    const { ceo, creative, service, price } = setup(ws);
    setBrain((req) => {
      const msgs = JSON.stringify(req.messages);
      if (!msgs.includes("tool_result")) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "p1", name: "produce_piece", input: { request: `${service} ${price}`, format: "post", concept: "demo" } }] };
      return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
    });
    await runAgentTurn({ agent: getAgent(ws, creative.id)!, channel: "web", history: [], userText: "post", depth: 1 });
    const id = listProductions(ws)[0].id;
    const t = (name: string) => (ownerProductionTools(ws) as unknown as Tool[]).find((x) => x.name === name)!;
    const r = await t("decide_piece").run({ id, decision: "reject", reason: "not for us", kind: "taste" });
    const after = [await t("approve_piece").run({ id }), await t("send_piece_to_my_whatsapp").run({ id }), await t("export_piece").run({ id })];
    evidence(`f5-${ws}-5b-refused`, { decide: r, after, status: getProduction(ws, id)!.status });
    expect(r).toMatch(/^Rejected/);
    expect(after[0]).toMatch(/^Not approved/);
    expect(after[1]).toMatch(/^Not sent/);
    expect(after[2]).toMatch(/^Not exported/);
    expect(getProduction(ws, id)!.status).toBe("rejected");
    void ceo;
  });

  it("5c an essential asset can't be made: nothing is delivered, the failure is visible, nothing can be sent", async () => {
    const { creative, service, price } = setup(ws);
    failRender = true;
    let toolResult = "";
    setBrain((req) => {
      const msgs = JSON.stringify(req.messages);
      if (!msgs.includes("tool_result")) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "p1", name: "produce_piece", input: { request: `${service} ${price}`, format: "post", concept: "demo" } }] };
      toolResult = msgs;
      return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
    });
    await runAgentTurn({ agent: getAgent(ws, creative.id)!, channel: "web", history: [], userText: "post", depth: 1 });
    const list = listProductions(ws);
    evidence(`f5-${ws}-5c-asset-failed`, { productions: list.map((p) => ({ id: p.id, status: p.status, review: p.review })), toolResultSeenByModel: toolResult.slice(0, 600) });
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("failed");
    expect(toolResult).toMatch(/render engine unavailable|failed|error/i);
    const send = (ownerProductionTools(ws) as unknown as Tool[]).find((x) => x.name === "send_piece_to_my_whatsapp")!;
    expect(await send.run({ id: list[0].id })).toMatch(/^Not sent/);
    expect(calls.length).toBeGreaterThan(0);
  });
});
