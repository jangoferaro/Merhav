/**
 * T5 (owner decision, section 5): work reaches the designer from marketing (the CMO) and from the CEO, and her result
 * comes back. A SCRIPTED model (no key, no network, no money): it proves the wiring the real model is given (the
 * routing in the instructions, the delegate targets, the hand-off text of the CEO's tools), not the model's judgement.
 * Both markets: Tamar (he) and Giada (it).
 *
 *  1. A CMO request reaches the designer: the CMO's instructions route designed stills to the designer (the old
 *     sentence that sent them only to the creative producer is gone), the designer is a delegate_task target, and
 *     the chain CEO → CMO → designer carries the task down and her result back up.
 *  2. A CEO fix decision reaches the designer: decide_piece (fix) names the real route (delegate_task to the
 *     marketing head, asking that the designer does it; the CEO has no ask_teammate), and following it the designer
 *     receives the piece id and the owner's reason.
 *  3. A paid-picture approval reaches the designer the same way; the approval rule is unchanged (only the owner's
 *     words in that chat; a request is still approved only through picture_spend).
 */
import { beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("../economy7d14/capture");
const { T5_HANDOFF_TEXT: T5_SHIPPED, LUCA_CREATIVO } = await import("../upgrades/releases");
// Round 2 (owner decision): a NEW Italian install names the creative lead by his new label in the same routing
// sentence (cmo v3, releases.ts RELEASES_LUCA_CREATIVO); the routing itself is unchanged. Hebrew is unchanged.
const T5_HANDOFF_TEXT = { ...T5_SHIPPED, cmo: { he: T5_SHIPPED.cmo.he, it: { ...T5_SHIPPED.cmo.it, to: T5_SHIPPED.cmo.it.to.replace(LUCA_CREATIVO.cmo.from, LUCA_CREATIVO.cmo.to) } } };

type Block = { type: string; text?: string; name?: string; input?: Record<string, unknown>; id?: string; tool_use_id?: string; content?: unknown };
type Script = (who: string, p: { system: string; tools: { name: string; input_schema: { properties?: Record<string, { enum?: string[] }> } }[]; messages: { role: string; content: string | Block[] }[] }) => { content: Block[]; stop_reason: string };
let script: Script = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
const seen: { who: string; system: string; tools: string[]; lastUser: string }[] = [];
const names = new Map<string, string>();

beforeAll(async () => {
  setDb(openDb(":memory:"));
  await installFakeModel((p) => {
    const sys = String(p.system);
    const name = /^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "?";
    const who = names.get(name) ?? "?";
    const msgs = p.messages as { role: string; content: string | Block[] }[];
    const last = msgs[msgs.length - 1];
    seen.push({ who, system: sys, tools: ((p.tools as { name: string }[]) ?? []).map((t) => t.name), lastUser: typeof last.content === "string" ? last.content : JSON.stringify(last.content) });
    return script(who, p as never) as never;
  });
});

let n = 0;
const use = (name: string, input: Record<string, unknown>): { content: Block[]; stop_reason: string } => ({ content: [{ type: "tool_use", id: `toolu_t5_${++n}`, name, input }], stop_reason: "tool_use" });
const say = (text: string) => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });
const lastToolResult = (p: { messages: { role: string; content: string | Block[] }[] }) => {
  const last = p.messages[p.messages.length - 1];
  if (typeof last.content === "string") return null;
  const r = last.content.find((b) => b.type === "tool_result");
  return r ? (typeof r.content === "string" ? r.content : JSON.stringify(r.content)) : null;
};
const enumOf = (p: Parameters<Script>[1], tool: string) => p.tools.find((t) => t.name === tool)?.input_schema.properties?.specialist?.enum ?? [];

async function business(market: "he" | "it") {
  const id = `ws_t5_${market}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, market === "he" ? "סטודיו לדוגמה" : "Studio Esempio", market, "business");
  const { installTeam } = await import("../modules/team");
  installTeam(id);
  const { listAgents } = await import("../modules/agents");
  const agents = listAgents(id);
  for (const a of agents) names.set(a.name, a.catalog_key ?? "");
  const by = (k: string) => agents.find((a) => a.catalog_key === k)!;
  return { id, ceo: by("ceo"), cmo: by("cmo"), designer: by("designer"), creative: by("creative") };
}

describe.each(["he", "it"] as const)("T5 hand-off to the designer [%s]", (market) => {
  it("1. a CMO request reaches the designer and her result comes back up to the CEO", async () => {
    const b = await business(market);
    const ROUTE = T5_HANDOFF_TEXT.cmo[market];
    script = (who, p) => {
      const back = lastToolResult(p);
      if (who === "ceo") return back ? say(`CEO: ${back}`) : use("delegate_task", { specialist: b.cmo.name, task: market === "he" ? "מודעה לאינסטגרם מהתמונה של בעל העסק" : "Un annuncio Instagram dalla foto del titolare" });
      if (who === "cmo") {
        // The scripted CMO follows its own instructions: a designed still goes to the designer (named in the routing).
        expect(p.system).toContain(ROUTE.to);
        expect(p.system).not.toContain(ROUTE.from);
        expect(enumOf(p, "delegate_task")).toContain(b.designer.name);
        return back ? say(`CMO: ${back}`) : use("delegate_task", { specialist: b.designer.name, task: "designed still for the owner's ad (T5 proof)" });
      }
      if (who === "designer") return say("DESIGNER-RESULT: piece p_t5 is a draft waiting for the owner");
      return say("ok");
    };
    seen.length = 0;
    const { runAgentTurn } = await import("../modules/agents");
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: market === "he" ? "תכין לי מודעה" : "Fammi un annuncio", byOwner: true });
    expect(seen.map((s) => s.who)).toEqual(["ceo", "cmo", "designer", "cmo", "ceo"]);
    expect(seen.find((s) => s.who === "designer")!.lastUser).toContain("designed still");
    expect(r.text).toContain("DESIGNER-RESULT: piece p_t5");
  });

  it("2. a CEO fix decision reaches the designer with the piece id and the owner's reason (delegate_task, not ask_teammate)", async () => {
    const b = await business(market);
    const pid = `p_t5fix_${market}`;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(pid, b.id, b.designer.id, "post", "{}", "in_review", "[]", "{}", `idem_${pid}`, 0, 0);
    const REASON = market === "he" ? "המחיר קטן מדי, לא רואים אותו בטלפון" : "Il prezzo è troppo piccolo, non si legge sul telefono";
    let route = "";
    script = (who, p) => {
      const back = lastToolResult(p);
      if (who === "ceo") {
        expect(p.tools.map((t) => t.name)).not.toContain("ask_teammate");
        if (!back) return use("decide_piece", { id: pid, decision: "fix", reason: REASON, kind: "quality" });
        if (back.includes("Change asked")) {
          route = back;
          const head = /with delegate_task to (.+?), asking that (.+?) does it/.exec(back);
          expect(head?.[1]).toBe(b.cmo.name);
          expect(head?.[2]).toBe(b.designer.name);
          return use("delegate_task", { specialist: head![1], task: `Owner's fix for piece ${pid} (a new round of that piece), for ${head![2]}: "${REASON}"` });
        }
        return say(`CEO: ${back}`);
      }
      if (who === "cmo") {
        expect(p.system).toContain(T5_HANDOFF_TEXT.cmo[market].to);
        return back ? say(`CMO: ${back}`) : use("delegate_task", { specialist: b.designer.name, task: seen[seen.length - 1].lastUser });
      }
      if (who === "designer") return say(`DESIGNER-FIXED ${pid}`);
      return say("ok");
    };
    seen.length = 0;
    const { runAgentTurn } = await import("../modules/agents");
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REASON, byOwner: true });
    expect(route).toMatch(/Now hand the change on with delegate_task to/);
    const d = seen.find((s) => s.who === "designer")!;
    expect(d.lastUser).toContain(pid);
    expect(d.lastUser).toContain(REASON);
    expect(r.text).toContain(`DESIGNER-FIXED ${pid}`);
    expect((db().prepare("SELECT status FROM productions WHERE id = ?").get(pid) as { status: string }).status).toBe("needs_changes");
  });

  it("3. a paid-picture approval reaches the designer; approval still only through picture_spend", async () => {
    const b = await business(market);
    const $ = await import("../modules/visual/spend");
    const req = $.requestSpend(b.id, "generate", 0.05, "T5 proof picture");
    expect(req.status).toBe("awaiting_approval");
    script = (who, p) => {
      const back = lastToolResult(p);
      if (who === "ceo") {
        if (!back) return use("picture_spend", { action: "approve", id: req.id });
        if (back.startsWith("Approved")) {
          const head = /with delegate_task to (.+?), asking that (.+?) does it/.exec(back)!;
          expect([head[1], head[2]]).toEqual([b.cmo.name, b.designer.name]);
          return use("delegate_task", { specialist: head[1], task: `For ${head[2]}: request ${req.id} is approved` });
        }
        return say(`CEO: ${back}`);
      }
      if (who === "cmo") return back ? say(`CMO: ${back}`) : use("delegate_task", { specialist: b.designer.name, task: seen[seen.length - 1].lastUser });
      if (who === "designer") return say(`DESIGNER-GOT ${req.id}`);
      return say("ok");
    };
    seen.length = 0;
    const { runAgentTurn } = await import("../modules/agents");
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: market === "he" ? "כן, מאשר את התמונה" : "Sì, approvo l'immagine", byOwner: true });
    expect($.requests(b.id).find((x) => x.id === req.id)!.status).toBe("approved");
    expect(seen.find((s) => s.who === "designer")!.lastUser).toContain(req.id);
    expect(r.text).toContain(`DESIGNER-GOT ${req.id}`);
    // The designer herself still has no approval tool: the owner's yes is recorded only in the owner's chat.
    expect(seen.find((s) => s.who === "designer")!.tools).not.toContain("picture_spend");
  });
});
