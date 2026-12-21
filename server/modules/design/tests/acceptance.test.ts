/**
 * 7D.2 acceptance (section 11). Two kinds of proof, kept apart:
 *  - CHAIN (scripted model, fake SDK): Maya -> Gal -> the designer, who asks the copywriter for words, reads the
 *    brand, retrieves knowledge, proposes three directions, chooses, renders (real Chromium) and leaves a DRAFT.
 *    This proves the wiring and the code's limits, NOT what a real model would design.
 *  - TOOLS (no model): the designer's tools called directly: brand kit use, references, tool choice, a missing
 *    picture, a conflicting price, a format change, a fix after critique, preferences, isolation, cost limits.
 * Upgrade of an existing business and rollback: agent.test.ts. Nothing here is sent, paid or published.
 */
import { describe, expect, it, vi } from "vitest";
process.env.DIRECTIONS_SHUFFLE = "0"; // these cases choose by the written index
vi.mock("@anthropic-ai/sdk", async () => await import("../../../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../../../regression-agents/fakeSdk");
const { db } = await import("../../../db");
const { ENV } = await import("../../../env");
const { installTeam } = await import("../../team");
const { getAgent, runAgentTurn } = await import("../../agents");
const { listProductions } = await import("../../studio/production");
const { designTools, MAX_RENDERS_PER_TURN, MAX_CRITIQUES_PER_TURN, MAX_ROUNDS_PER_PIECE } = await import("../tools");
const { learningsFor } = await import("../learnings");
const { rounds } = await import("../blindCritic");
const { saveBrandKit } = await import("../../brandkit");
const { saveUpload } = await import("../../studio");
const { fresh, agentByKey } = await import("../../../upgrades/tests/setup");
const { CAFE_DIRECTIONS } = await import("../../../../scripts/design-demos/cafe");
const { PERFUME_DIRECTIONS } = await import("../../../../scripts/design-demos/perfume");

(ENV as { market?: unknown }).market = null;
type Tool = { name: string; run: (i: unknown) => Promise<string> };
const tool = (ws: string, name: string, tools?: Tool[]) => (tools ?? (designTools(ws, "designer") as unknown as Tool[])).find((t) => t.name === name)!;
const PROFILE = { he: { services: [{ name: "אספרסו", price: "12 ₪" }] }, it: { services: [{ name: "Campioncino", price: "€9" }] } };
const page = (loc: "he" | "it", price: string, extra = "") => `<div style="width:100%;height:100%;background:#1d1a17;color:#f4ece0;position:relative;font-family:Heebo">
  <h1 style="position:absolute;top:240px;right:90px;left:90px;font-weight:800;font-size:110px;line-height:1.05;margin:0">${loc === "he" ? "בוקר טוב" : "Buongiorno"}</h1>
  <p style="position:absolute;top:520px;right:90px;left:90px;font-size:48px;margin:0">${loc === "he" ? "אספרסו" : "Campioncino"} ${price}</p>${extra}
  <div data-role="logo" style="position:absolute;bottom:420px;right:90px;width:140px;height:60px;border:3px solid #f4ece0"></div>
</div>`;

function setup(ws: "he1" | "it1") {
  fresh();
  installTeam(ws);
  const loc = ws === "he1" ? "he" : "it";
  db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify(PROFILE[loc]), ws);
  return loc;
}

for (const ws of ["he1", "it1"] as const) {
  const loc = ws === "he1" ? "he" : "it";
  const price = loc === "he" ? "12 ₪" : "€9";
  describe(`[${loc}] 7D.2 acceptance`, () => {
    it("CHAIN Maya -> Gal -> designer: copy from the copywriter, brand, knowledge, 3 directions, choice, render: a draft waits for the owner; nothing is sent", async () => {
      setup(ws);
      const ceo = getAgent(ws, agentByKey(ws, "ceo")!.id)!;
      const gal = getAgent(ws, agentByKey(ws, "cmo")!.id)!;
      const des = getAgent(ws, agentByKey(ws, "designer")!.id)!;
      const adi = getAgent(ws, agentByKey(ws, "copywriter")!.id)!;
      const seen: Record<string, string[]> = {};
      const dirs = loc === "he" ? CAFE_DIRECTIONS : PERFUME_DIRECTIONS;
      setBrain((req) => {
        const sys = req.system ?? "";
        const names = (req.tools ?? []).map((t) => t.name);
        const who = sys.includes(`You are "${des.name}"`) ? "designer" : sys.includes(`You are "${adi.name}"`) ? "adi" : sys.includes(`You are "${gal.name}"`) ? "gal" : "maya";
        seen[who] ??= names;
        const msgs = JSON.stringify(req.messages);
        const n = msgs.match(/tool_result/g)?.length ?? 0;
        const use = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
        const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
        if (who === "maya") return n === 0 ? use("m1", "delegate_task", { specialist: gal.name, task: "a morning post" }) : end("ok");
        if (who === "gal") return n === 0 ? use("g1", "delegate_task", { specialist: des.name, task: "design a morning post" }) : end("ok");
        if (who === "adi") return end(loc === "he" ? "COPY: בוקר טוב" : "COPY: Buongiorno");
        const steps = [
          () => use("d1", "ask_teammate", { teammate: adi.name, request: "the headline" }),
          () => use("d2", "brand_visual_language", { action: "get" }),
          () => use("d3", "recall_design_knowledge", { query: "poster typography hierarchy" }),
          () => use("d4", "propose_directions", { brief: "a morning post for the business", directions: dirs }),
          () => {
            const id = msgs.match(/Directions saved \(([^)]+)\)/)![1];
            return use("d5", "choose_direction", { directions_id: id, index: 0, reason: "fits the goal and is free to make" });
          },
          () => use("d6", "render_still", { format: "story", subject: "morning", request: "a morning post", html: page(loc, price), rationale: "dark warm, type as hero", directions_id: msgs.match(/Directions saved \(([^)]+)\)/)![1] }),
        ];
        return n < steps.length ? steps[n]() : end("draft ready for the owner");
      });
      await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: "make a morning post", byOwner: true });
      const all = JSON.stringify(calls.map((c) => c.messages));
      expect(all).toContain("COPY:"); // the copywriter's words reached the designer
      expect(all).toContain("Brand kit:");
      expect(all).toContain("Design school:");
      expect(all).toContain("Directions saved");
      expect(all).toContain("Render it with render_still");
      const list = listProductions(ws);
      expect(list).toHaveLength(1);
      expect(list[0].status).toBe("in_review"); // a draft for the owner
      for (const who of ["designer", "gal"]) for (const t of ["approve_piece", "send_piece_to_my_whatsapp", "send_to_my_whatsapp"]) expect(seen[who]).not.toContain(t);
      expect(seen.adi).not.toContain("ask_teammate"); // the colleague cannot ask further: no loops
      expect(seen.adi).not.toContain("delegate_task");
    }, 60_000);

    it("TOOLS: brand kit in the language; references retrieved; honest tool choice", async () => {
      setup(ws);
      saveBrandKit(ws, { name: loc === "he" ? "רעש לבן" : "Ombra di Sale" });
      expect(await tool(ws, "brand_visual_language").run({ action: "get" })).toContain(loc === "he" ? "רעש לבן" : "Ombra di Sale");
      const saved = await tool(ws, "brand_visual_language").run({ action: "save", patch: { rules: ["two inks only"] }, note: "first proposal" });
      expect(saved).toContain("version 1");
      expect(await tool(ws, "brand_visual_language").run({ action: "get" })).toContain("two inks only");
      expect(await tool(ws, "recall_design_knowledge").run({ query: "poster typography" })).toMatch(/References \(learn the principle, never copy the look\)/);
      const box = await tool(ws, "design_toolbox").run({});
      expect(box).toMatch(/video/i);
      expect(box).toMatch(/forbidden|not allowed|never/i);
    });

    it("TOOLS: a conflicting price and a picture from another business are blocked; a format change is its own piece", async () => {
      setup(ws);
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('other','Other','he','pro',0)").run();
      const foreign = saveUpload("other", "photo", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", {});
      const wrong = loc === "he" ? "9 ₪" : "€7";
      const r1 = await tool(ws, "render_still").run({ format: "post", subject: "price", request: "a post", html: page(loc, wrong, `<img src="media:${foreign.id}" style="position:absolute;top:10px;left:10px;width:10px">`), rationale: "checking the price" });
      expect(r1).toMatch(/offer/);
      expect(r1).toMatch(/not found in this business/);
      expect(r1).toContain("blocking problems");
      const r2 = await tool(ws, "render_still").run({ format: "story", subject: "price story", request: "a story", html: page(loc, price), rationale: "the same, as a story" });
      expect(r2).toContain("Rendered story");
      expect(r2).toContain("waiting for the owner");
    }, 60_000);

    it("TOOLS: a fix after critique keeps before and after; the critic never judges without the picture", async () => {
      setup(ws);
      const t = designTools(ws, "designer") as unknown as Tool[];
      const bad = page(loc, price).replace("color:#f4ece0", "color:#2a2622");
      // 7D.5: with the code autofix on, the contrast is fixed before measuring and said so (no model round)...
      const fixedInCode = await tool(ws, "render_still", t).run({ format: "post", subject: "fix in code", request: "a post", html: bad, rationale: "first round" });
      expect(fixedInCode).toMatch(/Fixed in code before measuring[^\n]*color:/);
      // ...and with it off, the model's own fix round keeps before and after.
      process.env.DESIGN_AUTOFIX = "0";
      try {
        await tool(ws, "render_still", t).run({ format: "post", subject: "fix", request: "a post", html: bad, rationale: "first round" });
        await tool(ws, "render_still", t).run({ format: "post", subject: "fix", request: "a post", html: page(loc, price), rationale: "second round, contrast fixed" });
      } finally {
        delete process.env.DESIGN_AUTOFIX;
      }
      const rs = rounds(ws, "fix");
      expect(rs.map((r) => r.round)).toEqual([1, 2]);
      expect(rs[0].tech.some((f) => f.check === "contrast")).toBe(true);
      expect(rs[1].tech.filter((f) => f.severity === "block")).toEqual([]);
      expect(await tool(ws, "critique_design", t).run({ media_id: "does-not-exist", subject: "fix", brief: "a post", rationale: "r" })).toMatch(/^No critique/);
    }, 60_000);

    it("TOOLS: preferences stay in this business; general rules are not written from one business", async () => {
      setup(ws);
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('other','Other','he','pro',0)").run();
      expect(await tool(ws, "record_design_learning").run({ layer: "owner_pref", statement: "The owner dislikes pink", source: "owner_feedback", confidence: 0.9, retest: "show one pink option next month" })).toContain("Saved for this business");
      expect(learningsFor(ws).find((l) => l.statement.includes("pink"))!.confidence).toBeLessThanOrEqual(0.6); // one reaction is never certain
      expect(learningsFor("other").some((l) => l.statement.includes("pink"))).toBe(false);
      expect(await tool(ws, "record_design_learning").run({ layer: "general", statement: "Pink never works", source: "owner_feedback", confidence: 0.9, retest: "none really" })).toMatch(/^Not saved/);
    });

    it("TOOLS: cost control: renders and critiques per task are capped; a paid direction gets a plan, not an image", async () => {
      setup(ws);
      const t = designTools(ws, "designer") as unknown as Tool[];
      const dirs = loc === "he" ? CAFE_DIRECTIONS : PERFUME_DIRECTIONS;
      const saved = await tool(ws, "propose_directions", t).run({ brief: "a campaign for the business", directions: dirs });
      const id = saved.match(/Directions saved \(([^)]+)\)/)![1];
      const paidIndex = dirs.findIndex((d) => d.cost === "paid");
      if (paidIndex >= 0) expect(await tool(ws, "choose_direction", t).run({ directions_id: id, index: paidIndex, reason: "the owner wants to see the paid one" })).toMatch(/do not make one/);
      expect(await tool(ws, "propose_directions", t).run({ brief: "the same idea three times", directions: [dirs[0], dirs[0], dirs[0]] })).toMatch(/^Not accepted/);
      // A full set fits: post, story and reel frame, each a first round and one fix (6 renders).
      expect(MAX_ROUNDS_PER_PIECE).toBe(2);
      expect(MAX_RENDERS_PER_TURN).toBe(6);
      const fmts = ["post", "story", "reel_frame"] as const;
      for (const f of fmts) for (let r = 0; r < 2; r++) expect(await tool(ws, "render_still", t).run({ format: f, subject: `set ${f}`, request: "a post", html: page(loc, price), rationale: `round ${r + 1} of the set` })).toMatch(/^(Rendered|Already made)/);
      // A third round of a piece is refused, and so is a seventh render.
      expect(await tool(ws, "render_still", t).run({ format: "post", subject: "set post", request: "a post", html: page(loc, price), rationale: "a third round" })).toMatch(/^Not rendered: "set post" already has a first round and one fix/);
      expect(await tool(ws, "render_still", t).run({ format: "post", subject: "one too many", request: "a post", html: page(loc, price), rationale: "cap check round" })).toMatch(/^Not rendered: 6 renders/);
      for (const f of fmts) for (let r = 0; r < 2; r++) await tool(ws, "critique_design", t).run({ media_id: "none", subject: `set ${f}`, brief: "brief", rationale: "r" });
      expect(await tool(ws, "critique_design", t).run({ media_id: "none", subject: "set post", brief: "brief", rationale: "r" })).toMatch(/^Not critiqued: "set post"/);
      expect(await tool(ws, "critique_design", t).run({ media_id: "none", subject: "other", brief: "brief", rationale: "r" })).toMatch(/^Not critiqued: 6 critiques/);
      expect(MAX_CRITIQUES_PER_TURN).toBe(6);
    }, 120_000);
  });
}
