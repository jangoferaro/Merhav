import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import * as B from "./modules/economy/budget";
import { route, ROUTES } from "./modules/economy/routing";
import { budgeted, messagesChars, messagesImages, worstCase } from "./llm";
import { UserError } from "./errors";
import { ENV } from "./env";

setDb(openDb(":memory:"));
const clearCaps = () => db().exec("DELETE FROM budget_caps; DELETE FROM budget_ledger;");
afterEach(clearCaps);

describe("budget control (7D.4)", () => {
  it("holds the worst case, settles the real cost, and stops at each level", () => {
    B.setCap("piece", "*", 1);
    const a = B.withBudgetScope({ task: "t1", piece: "p1" }, () => B.reserve({ ws: "w", kind: "llm", what: "designer", estUsd: 0.6 }));
    expect(a.ok).toBe(true);
    // Held at 0.6 while open: another 0.6 for the same piece does not fit under $1.
    const b = B.withBudgetScope({ task: "t1", piece: "p1" }, () => B.reserve({ ws: "w", kind: "llm", what: "critic", estUsd: 0.6 }));
    expect(b).toMatchObject({ ok: false, level: "piece", capUsd: 1 });
    // Settled at its real cost, the room comes back.
    B.settle((a as B.Reserved).id, 0.12);
    expect(B.used("piece", "w", { piece: "p1" })).toBe(0.12);
    const c = B.withBudgetScope({ task: "t1", piece: "p1" }, () => B.reserve({ ws: "w", kind: "llm", what: "critic", estUsd: 0.6 }));
    expect(c.ok).toBe(true);
    // Another piece is not affected; the task carries both.
    const d = B.withBudgetScope({ task: "t1", piece: "p2" }, () => B.reserve({ ws: "w", kind: "llm", what: "designer", estUsd: 0.6 }));
    expect(d.ok).toBe(true);
    expect(B.used("task", "w", { task: "t1" })).toBe(1.32);
  });

  it("enforces call, campaign, business-month, system-day and system-month caps", () => {
    B.setCap("call", "*", 0.5);
    expect(B.reserve({ ws: "w", kind: "llm", what: "x", estUsd: 0.51 })).toMatchObject({ ok: false, level: "call" });
    B.setCap("call", "*", null);
    B.setCap("campaign", "c1", 0.3);
    B.withBudgetScope({ campaign: "c1" }, () => expect(B.reserve({ ws: "w", kind: "image", what: "x", estUsd: 0.2 }).ok).toBe(true));
    B.withBudgetScope({ campaign: "c1" }, () => expect(B.reserve({ ws: "w", kind: "image", what: "x", estUsd: 0.2 })).toMatchObject({ ok: false, level: "campaign" }));
    B.setCap("business_month", "w2", 0.25);
    expect(B.reserve({ ws: "w2", kind: "llm", what: "x", estUsd: 0.2 }).ok).toBe(true);
    expect(B.reserve({ ws: "w2", kind: "llm", what: "x", estUsd: 0.1 })).toMatchObject({ ok: false, level: "business_month" });
    expect(B.reserve({ ws: "w3", kind: "llm", what: "x", estUsd: 0.1 }).ok).toBe(true); // other businesses are not held by w2's cap
    B.setCap("system_day", "*", 0.9);
    expect(B.reserve({ ws: "w4", kind: "llm", what: "x", estUsd: 0.5 })).toMatchObject({ ok: false, level: "system_day" }); // 0.2 + 0.2 + 0.1 already held today
    B.setCap("system_day", "*", null);
    B.setCap("system_month", "*", 0.55); // 0.5 held this month
    expect(B.reserve({ ws: "w4", kind: "llm", what: "x", estUsd: 0.1 })).toMatchObject({ ok: false, level: "system_month" });
  });

  it("parallel calls cannot pass a cap together, and a retry with the same key never counts twice", async () => {
    B.setCap("task", "*", 1);
    const tries = await Promise.all(
      Array.from({ length: 20 }, (_, i) => B.withBudgetScope({ task: "burst" }, async () => {
        await new Promise((r) => setTimeout(r, i % 3));
        return B.reserve({ ws: "w", kind: "llm", what: "loop", estUsd: 0.3 });
      }))
    );
    expect(tries.filter((t) => t.ok).length).toBe(3); // 3 x 0.3 fit under $1, the 4th does not
    expect(B.used("task", "w", { task: "burst" })).toBe(0.9);
    const k1 = B.reserve({ ws: "w", kind: "image", what: "pic", estUsd: 0.2, key: "spend-1" });
    const k2 = B.reserve({ ws: "w", kind: "image", what: "pic", estUsd: 0.2, key: "spend-1" });
    expect(k2).toMatchObject({ ok: true, reused: true, id: (k1 as B.Reserved).id });
    expect((db().prepare("SELECT count(*) AS n FROM budget_ledger WHERE key = 'spend-1'").get() as { n: number }).n).toBe(1);
  });

  it("a second server on the same database sees the first one's holds", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-"));
    const file = path.join(dir, "db.sqlite");
    const one = openDb(file);
    const two = openDb(file);
    try {
      setDb(one);
      B.setCap("business_month", "shared", 0.5);
      expect(B.reserve({ ws: "shared", kind: "llm", what: "a", estUsd: 0.4 }).ok).toBe(true);
      setDb(two);
      expect(B.reserve({ ws: "shared", kind: "llm", what: "b", estUsd: 0.2 })).toMatchObject({ ok: false, level: "business_month" });
    } finally {
      setDb(openDb(":memory:"));
      one.close();
      two.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("an open hold left by a crash is settled at its worst case, never lost; a refused call is released", () => {
    const r = B.reserve({ ws: "w", kind: "llm", what: "x", estUsd: 0.4 }) as B.Reserved;
    db().prepare("UPDATE budget_ledger SET at = at - 3600000 WHERE id = ?").run(r.id);
    expect(B.expireStale()).toBe(1);
    expect(B.costOf("w", { task: "" }).usd).toBe(0); // no task: not in a task's view
    expect(B.used("business_month", "w")).toBe(0.4);
    const s = B.reserve({ ws: "w", kind: "llm", what: "y", estUsd: 0.3 }) as B.Reserved;
    B.release(s.id, "refused before it ran");
    expect(B.used("business_month", "w")).toBe(0.4);
  });

  it("every model call goes through it: denied before the call, real cost after, failed tries counted", async () => {
    B.setCap("piece", "*", 0.05);
    let called = 0;
    await expect(
      B.withBudgetScope({ piece: "big" }, () => budgeted("w", "critic", "claude-opus-5-5", 0.08, async () => (called++, { usage: {} }), (m) => m.usage))
    ).rejects.toBeInstanceOf(UserError);
    expect(called).toBe(0); // nothing was sent
    B.setCap("piece", "*", 1);
    await B.withBudgetScope({ piece: "p" }, () => budgeted("w", "critic", "claude-opus-5-5", 0.3, async () => ({ usage: { input_tokens: 1000, output_tokens: 2000 } }), (m) => m.usage));
    expect(B.costOf("w", { piece: "p" }).usd).toBe(0.044); // 1000 x $4 + 2000 x $20 per million
    await expect(B.withBudgetScope({ piece: "p" }, () => budgeted("w", "critic", "claude-opus-5-5", 0.3, async () => { throw new Error("stream broke"); }, () => ({})))).rejects.toThrow("stream broke");
    expect(B.costOf("w", { piece: "p" }).usd).toBe(0.344); // the broken try may have been billed: counted at its worst case
  });

  it("estimates a conversation's worst case without counting pictures as base64", () => {
    const msgs = [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "A".repeat(500_000) } }, { type: "text", text: "שלום עולם" }] }, { role: "assistant", content: [{ type: "tool_use", id: "1", name: "x", input: { a: "bc" } }] }];
    expect(messagesChars(msgs)).toBe(9 + JSON.stringify({ a: "bc" }).length);
    expect(messagesImages(msgs)).toBe(1);
    expect(worstCase("claude-opus-5-5", 2500, 1, 1000)).toBeCloseTo(((1000 + 1600) * 5 + 1000 * 20) / 1e6, 8);
  });
});

describe("model routing (7D.4)", () => {
  it("keeps every unproven cheaper route on the main model, and switches only a proven one", () => {
    const before = process.env.ROUTES_PROVEN;
    try {
      delete process.env.ROUTES_PROVEN;
      for (const f of Object.keys(ROUTES)) expect(route(f).model).toBe(ENV.model);
      expect(route("wa-tighten")).toMatchObject({ tier: "economy", candidate: "claude-haiku-5-5", active: false, effort: "high" });
      expect(route("unknown-feature")).toMatchObject({ model: ENV.model, tier: "advanced" });
      process.env.ROUTES_PROVEN = "wa-tighten, design_critic_blind";
      expect(route("wa-tighten")).toMatchObject({ model: "claude-haiku-5-5", effort: "low", active: true });
      expect(route("design_critic_blind").model).toBe("claude-sonnet-5-5");
      expect(route("design_critic_judge").model).toBe(ENV.model); // advanced work never moves by this switch
      expect(route("blog").model).toBe(ENV.model);
    } finally {
      if (before === undefined) delete process.env.ROUTES_PROVEN;
      else process.env.ROUTES_PROVEN = before;
    }
  });

  it("names the local work so no model is called for it", () => {
    const local = Object.entries(ROUTES).filter(([, d]) => d.tier === "local").map(([k]) => k);
    expect(local).toEqual(expect.arrayContaining(["resize-crop-format", "typography-fit", "shadow-reflection-compose", "animation", "colour-correction", "technical-check"]));
    for (const [, d] of Object.entries(ROUTES)) if (d.tier === "economy" || d.tier === "standard") expect(d.prove).toBeTruthy();
  });
});

describe("unit economics (7D.4)", () => {
  it("prices an attempt (with an assumed redo share) from measured parts, and what is built now costs less than the 7D.3 way", async () => {
    const U = await import("./modules/economy/unitEconomics");
    const base = U.perPiece("baseline"), now = U.perPiece("now"), later = U.perPiece("after_eval");
    expect(base.model).toBeCloseTo((0.473 + 0.1335) * 1.25, 4);
    expect(now.total).toBeLessThan(base.total);
    expect(later.total).toBeLessThan(now.total);
    for (const s of U.SCENARIOS) {
      const f1 = U.forecast("now", 100, s), f2 = U.forecast("now", 10_000, s);
      expect(f2.total).toBeGreaterThan(f1.total * 90); // model money scales with businesses; renderers barely matter
      expect(f2.renderers).toBeGreaterThanOrEqual(f1.renderers);
    }
    for (const [k, v] of Object.entries(U.INPUTS)) expect(v.source.length, k).toBeGreaterThan(10); // every number says where it came from
  });
  it("never shows a cost per approved piece it has not measured", async () => {
    const U = await import("./modules/economy/unitEconomics");
    const f = U.funnel();
    expect(f.perAttempt.usd).toBeCloseTo(0.6067, 3);
    expect(f.perTechnicalPass.usd).toBeCloseTo(1.8201, 4);
    expect(f.perArtApproved.usd).toBeNull();
    expect(f.perPublishApproved.usd).toBeNull();
  });
});
