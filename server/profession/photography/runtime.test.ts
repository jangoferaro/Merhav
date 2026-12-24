// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * Photography knowledge through the REAL product paths, with a fake model that keeps every request (no network, no
 * money, no key), in both markets:
 *  - agent turns (runAgentTurn, the path of the owner's chat, routines and delegations): switch unset / off / garbage:
 *    every agent x channel request hashes as the product baseline (docs/agents-audit/7d15/baseline); on: only the
 *    roles with a slice change, by exactly the role note at the end of the system prompt and the shot_knowledge tool;
 *    customer channels and every other role are byte-identical;
 *  - the tool is dispatched by the real loop: its result (the market's cards, the role's slice) is in the next request;
 *  - the art critic's judge gets the checks of the techniques the maker chose (the blind viewer gets nothing);
 *  - the page writer gets the site slice.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../../db");
const { installFakeModel, sha } = await import("../../economy7d14/capture");
const { asBeforeLucaLabel } = await import("../../tests/lucaLabel");
const { NOW_LINE_RE } = await import("../../../shared/time");
const { marketLeaks } = await import("../core");
const { MARKERS, LOCALES } = await import("./core");
const A = await import("./agent");
const { VIDEO } = await import("./render");
const { NOT_FOR_VIDEO } = await import("./retrieve");

type Req = Record<string, unknown>;
let sink: Req[] = [];
let script: ((p: Req, n: number) => Record<string, unknown>) | null = null;
let calls = 0;
const text = (t = "ok") => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const use = (name: string, input: unknown) => ({ content: [{ type: "tool_use", id: `tu_${++calls}`, name, input }], stop_reason: "tool_use" });

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel((p, n) => (script ? script(p, n) : text()));
});
afterEach(() => {
  delete process.env.SHOTS_KNOWLEDGE;
  delete process.env.SHOTS_KNOWLEDGE_LOCALES;
  script = null;
  A.clearShotsTrace();
  A.forgetChosenShots();
});

const sysText = (r: Req) => (typeof r.system === "string" ? r.system : (r.system as { text: string }[]).map((b) => b.text).join("\n\n"));
const norm = (r: Req) => ({ ...r, system: typeof r.system === "string" ? r.system.replace(NOW_LINE_RE, "Today is DATE.") : r.system });
const toolNames = (r: Req) => ((r.tools as { name: string }[]) ?? []).map((t) => t.name);
const BASELINE = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../tests/fixtures/baseline7d15/agent-requests.json"), "utf8")) as Record<string, string>;

async function business(market: "he" | "it", id: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Studio Demo", market, "business");
  const { installTeam } = await import("../../modules/team");
  installTeam(id);
  const { listAgents } = await import("../../modules/agents");
  return listAgents(id);
}
const turn = async (o: Record<string, unknown>) => (await import("../../modules/agents")).runAgentTurn(o as never);

/** One turn per agent and channel, as the product baseline captures them (guidance/turns.test.ts). */
async function captureAll(prefix: string) {
  const out: { key: string; market: "he" | "it"; role: string; channel: string; req: Req }[] = [];
  for (const market of ["he", "it"] as const) {
    const agents = await business(market, `${prefix}_${market}`);
    for (const a of agents) {
      const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
      for (const ch of chans) {
        sink.length = 0;
        await turn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined });
        out.push({ key: `${market}:${a.catalog_key}:${ch}`, market, role: a.catalog_key ?? "", channel: ch, req: sink[0] });
      }
    }
  }
  return out;
}

describe("switch off: nothing changes", () => {
  for (const setting of [undefined, "off", "garbage"])
    it(`SHOTS_KNOWLEDGE=${setting ?? "(unset)"}: every agent x channel in he and it hashes as the product baseline; nothing is recorded`, async () => {
      if (setting) process.env.SHOTS_KNOWLEDGE = setting;
      const now = await captureAll(`off_${setting ?? "unset"}`);
      // Round 2 (owner decision): Luca's new label reaches new Italian installs; mapped back (tests/lucaLabel.ts), nothing else changed.
      expect(Object.fromEntries(now.map(({ key, req }) => [key, sha(JSON.parse(asBeforeLucaLabel(JSON.stringify(norm(req)))))]))).toEqual(BASELINE);
      for (const { req } of now) expect(toolNames(req)).not.toContain("shot_knowledge");
      expect(A.shotsTrace()).toEqual([]);
      // The whole team, in both markets: on a busy computer that takes longer than the usual five seconds.
    }, 60_000);
});

describe("switch on: the knowledge reaches the roles that use it, and only them", () => {
  it("relevant roles: the role note ends the system prompt and the tool is offered; everyone else and every customer channel: byte-identical", async () => {
    const off = new Map((await captureAll("cmp_off")).map((x) => [x.key, x.req]));
    process.env.SHOTS_KNOWLEDGE = "on";
    const on = await captureAll("cmp_on");
    const reached = new Set<string>();
    for (const { key, market, role, channel, req } of on) {
      const before = off.get(key)!;
      const relevant = A.AGENT_ROLES.includes(role) && channel !== "whatsapp" && channel !== "widget";
      if (!relevant) {
        expect(sha(norm(req)), key).toBe(sha(norm(before)));
        continue;
      }
      reached.add(`${market}:${role}`);
      // Tools: the same list plus shot_knowledge (before the loop's own server tools), nothing else changed.
      expect(toolNames(req).filter((n) => n === "shot_knowledge")).toHaveLength(1);
      expect((req.tools as { name: string }[]).filter((t) => t.name !== "shot_knowledge")).toEqual(before.tools);
      // System: the baseline system plus the role note (its own paragraph), nothing removed.
      const note = A.shotsPrompt(`cmp_on_${market}`, role);
      expect(sysText(norm(req))).toBe(`${sysText(norm(before))}\n\n${note}`);
      expect(note).toContain(LOCALES[market].usage[0]);
      expect(marketLeaks(note, market, MARKERS), key).toEqual([]);
      if (market === "it") expect(note).not.toMatch(/[\u0590-\u05FF]/);
      // No card is in the prompt: they come focused, by the tool.
      for (const f of Object.values(LOCALES[market].fields)) expect(note).not.toContain(f.check);
      expect(req.messages).toEqual(before.messages);
    }
    expect([...reached].sort()).toEqual(["he", "it"].flatMap((m) => A.AGENT_ROLES.map((r) => `${m}:${r}`)).sort());
  });

  it("the video note reaches the creative (Alon / Luca) and social roles: real footage only", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    await business("he", "vid_he");
    await business("it", "vid_it");
    for (const ws of ["vid_he", "vid_it"]) {
      expect(A.shotsPrompt(ws, "creative")).toContain(VIDEO);
      expect(A.shotsPrompt(ws, "social")).toContain(VIDEO);
      expect(A.shotsPrompt(ws, "designer")).not.toContain("Video: real footage only");
    }
  });

  it("SHOTS_KNOWLEDGE_LOCALES narrows the markets", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    process.env.SHOTS_KNOWLEDGE_LOCALES = "it";
    await business("he", "loc_he");
    await business("it", "loc_it");
    expect(A.shotsPrompt("loc_he", "designer")).toBe("");
    expect(A.shotsPrompt("loc_it", "designer")).not.toBe("");
  });
});

describe("the tool during the work: dispatched by the real loop, its result in the next request", () => {
  async function callTool(market: "he" | "it", role: string, ws: string, input: Record<string, unknown>) {
    const agents = await business(market, ws);
    const a = agents.find((x) => x.catalog_key === role)!;
    script = (_p, n) => (n === 1 ? use("shot_knowledge", input) : text("done"));
    sink.length = 0;
    await turn({ agent: a, channel: "web", history: [], userText: "photo work", byOwner: !a.parent_id });
    const msgs = sink[1].messages as { role: string; content: unknown }[];
    const last = msgs[msgs.length - 1].content as { type: string; content: unknown }[];
    const r = last.find((b) => b.type === "tool_result")!;
    return typeof r.content === "string" ? r.content : (r.content as { text: string }[]).map((x) => x.text).join("");
  }

  it("Tamar (he) chooses by goal and material: Hebrew cards with from-existing and the check, at most three", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("he", "designer", "t_he", { task: "choose", purpose: "product_page", goals: ["shape", "comparison"], seen: ["front_and_side_visible", "front_visible"] });
    expect(out).toContain(LOCALES.he.fields["shots.three_quarter"].from_existing);
    expect(out).toContain(LOCALES.he.fields["shots.three_quarter"].check);
    expect(out).not.toContain(LOCALES.he.fields["shots.three_quarter"].phone_tip);
    expect((out.match(/^- .* \[[a-z_]+\]/gm) ?? []).length).toBeLessThanOrEqual(3);
    expect(marketLeaks(out, "he", MARKERS)).toEqual([]);
    expect(A.shotsTrace().find((t) => t.via === "tool")).toMatchObject({ role: "designer", task: "choose" });
  });

  it("Giada (it): Italian only, the same logic", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("it", "designer", "t_it", { task: "choose", purpose: "product_page", goals: ["shape", "comparison"], seen: ["front_and_side_visible", "front_visible"] });
    expect(out).toContain(LOCALES.it.fields["shots.three_quarter"].from_existing);
    expect(out).not.toMatch(/[\u0590-\u05FF]/);
    expect(marketLeaks(out, "it", MARKERS)).toEqual([]);
  });

  it("Luca (it) plans a video: a real-footage shot list, with the phone tip the owner films by, nothing composite", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("it", "creative", "v_it", { task: "shot_list", purpose: "video", goals: ["demonstration", "experience", "attention", "launch"] });
    expect(out).toContain(VIDEO);
    expect(out).toContain("Owner phone tip:");
    for (const id of NOT_FOR_VIDEO) expect(out).not.toContain(`[${id}]`);
  });

  it("Alon (he) asks for an AI video brief: refused, no generated video path", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("he", "creative", "v_he", { task: "ai_brief", purpose: "video", goals: ["demonstration"] });
    expect(out).toMatch(/forbids AI-generated video and any generated frame sequence/);
    expect(out).not.toMatch(/\[[a-z_]+\] \|/);
  });

  it("Shira (he) guides the owner: one card, the phone tip only, plain", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("he", "social", "s_he", { task: "owner_guide", goals: ["scale", "handling"] });
    expect((out.match(/^- .* \[[a-z_]+\]/gm) ?? []).length).toBe(1);
    expect(out).toContain("Owner phone tip:");
    expect(out).not.toContain("Check:");
  });

  it("Maya (CEO, it): a price-only change keeps the shot, asks for no photo", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("it", "ceo", "c_it", { task: "reuse_check", change: "price_only", goals: ["conversion"] });
    expect(out).toMatch(/Keep the approved shot.*Do not request a new photo/);
    expect(out).not.toMatch(/\[[a-z_]+\] \|/);
  });

  it("a task outside the role is refused by the tool (the CMO has no owner-guide task)", async () => {
    process.env.SHOTS_KNOWLEDGE = "on";
    const out = await callTool("he", "cmo", "m_he", { task: "owner_guide" });
    expect(out).toMatch(/Not part of your work/);
  });
});

describe("the art critic: the checks of the chosen techniques, in the judge only", () => {
  it("he and it: the maker's chosen techniques (recorded by the tool) reach the judge with their check; the blind viewer gets nothing; off: nothing", async () => {
    const L = await import("../../llm");
    const prompts: { feature: string; prompt: string; system: string }[] = [];
    const c = L.llm() as unknown as { messages: { parse: unknown } };
    const orig = c.messages.parse;
    c.messages.parse = async (p: { model: string; system: string; messages: { content: unknown }[] }) => {
      const content = p.messages[0].content;
      const prompt = typeof content === "string" ? content : (content as { type: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text).join("");
      const judge = /Brief:/.test(prompt);
      prompts.push({ feature: judge ? "judge" : "blind", prompt, system: p.system });
      const blind = { businessGuess: "x", offerSeen: "x", audienceGuess: "x", messageRead: "x", attention: "x", actionAsked: "x", feeling: "x", unclear: [], subject: "x", readingOrder: [], textRead: [], composition: "x", color: "x", typography: "x", mood: "x", firstImpression: "x", problemsSeen: [] };
      const judgement = { dimensions: [], intentGap: "none", topFixes: [], verdict: "ready" };
      return { id: "f", model: p.model, content: [], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, parsed_output: judge ? judgement : blind };
    };
    try {
      const { blindCritique } = await import("../../modules/design/blindCritic");
      const sharp = (await import("sharp")).default;
      const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#cc8844" } }).png().toBuffer();
      for (const market of ["he", "it"] as const) {
        const ws = `crit_${market}`;
        db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "x", market, "business");
        // Off: the judge prompt has no photography line.
        prompts.length = 0;
        await blindCritique(ws, { subject: "s0", mediaId: "m0", picture: { mime: "image/png", data: png }, brief: "brief", rationale: "why", tech: [] });
        expect(prompts.find((x) => x.feature === "judge")!.prompt).not.toContain("Photography techniques");
        // On: the designer records her choice through the real tool, then the critic judges.
        process.env.SHOTS_KNOWLEDGE = "on";
        const tool = A.shotsTool(ws, "designer")!;
        await tool.run({ task: "choose", goals: ["recognition"], chosen: ["hero", "straight_on"] } as never);
        prompts.length = 0;
        await blindCritique(ws, { subject: "s1", mediaId: "m1", picture: { mime: "image/png", data: png }, brief: "brief", rationale: "why", tech: [] });
        const judge = prompts.find((x) => x.feature === "judge")!.prompt;
        const blindP = prompts.find((x) => x.feature === "blind")!;
        expect(judge).toContain(LOCALES[market].fields["shots.hero"].check);
        expect(judge).toContain(LOCALES[market].fields["shots.straight_on"].check);
        expect(judge).toContain("for the goal recognition");
        expect(judge).not.toContain(LOCALES[market].fields["shots.hero"].phone_tip);
        expect(blindP.prompt + blindP.system).not.toContain("Photography");
        expect(marketLeaks(judge.slice(judge.indexOf("Photography techniques")), market, MARKERS)).toEqual([]);
        delete process.env.SHOTS_KNOWLEDGE;
      }
    } finally {
      c.messages.parse = orig;
    }
  });
});
