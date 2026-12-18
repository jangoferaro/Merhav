/**
 * 7D.16-M3: readiness of the Hebrew blind pilot, free (fake model, no network, no key, no money).
 *  - arm A is the 7D.15 baseline: its whole first request on every sealed case matches the snapshot recorded on the
 *    baseline code (4ff5603) before anything of 7D.16 was merged; arm B is the frozen doctrine text; the judge is frozen;
 *  - the cache mechanism is the same in both arms (breakpoints, cache settings, every other request parameter);
 *  - the plan with B's measured text fits the owner's $5.00; above it the run refuses before any spend and names the gap;
 *  - the experiment's own cap guard refuses a call BEFORE it leaves when committed + its worst case > cap; call states
 *    measured / not billed / unknown (worst case held) are kept apart;
 *  - per case and arm: four token kinds in tokens and dollars, calls, state change, response time, completed, failures;
 *  - gates first in code; the tool-result notes of the layer never reach the judge, the transcripts or the page;
 *  - the blind page: phone-friendly, RTL, all the brief's fields, no arm / score / cost; one real run per folder.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
const H = await import("../../scripts/studio-lab/phase7d15/K3/harness");
const M = await import("../../scripts/studio-lab/phase7d15/K3/meter");
const J = await import("../../scripts/studio-lab/phase7d15/K3/judge");
const P = await import("../../scripts/studio-lab/phase7d15/K3/page");

const base = (over: Partial<ReturnType<typeof H.parseArgs>> = {}) => ({ ...H.parseArgs([]), ...over });
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const price = (u: { model?: string | null; input: number; output: number; cacheRead: number; cacheWrite: number }) => (u.input * 4 + u.output * 20 + u.cacheRead * 0.2 + u.cacheWrite * 5) / 1e6;
const call = (o: Partial<import("../../scripts/studio-lab/phase7d15/K3/meter").CallRec>) =>
  ({ case: "c1", arm: "A", phase: "agent", model: "claude-opus-5-5", input: 1000, output: 100, cacheWrite: 0, cacheRead: 0, latencyMs: 10, usd: 0.006, requestHash: "x", systemChars: 10, messageChars: 10, toolNames: [], ok: true, state: "measured", ...o }) as import("../../scripts/studio-lab/phase7d15/K3/meter").CallRec;

describe("7D.16-M3: frozen arms and judge (7D.17: the 7D.16 freeze is historical, checked on its own code)", () => {
  // 7D.17 (changed on purpose, see docs/agents-audit/7d17/N5/RESULTS.md): product fixes of 7D.17 (N2's
  // list_service_cases text) change today's requests, so the 7D.16 freeze no longer matches HEAD, and it must not be
  // edited (evidence). It is verified against the code the pilot ran on (92b5058); the next real test gets its own
  // freeze (--freeze-next, docs/agents-audit/7d17/freeze), and a real run still refuses on any difference.
  const scratch = tmp("m3hist-");
  it("the historical freeze files are byte-unchanged", () => {
    for (const [f, want] of Object.entries(H.HISTORICAL_FREEZE_SHA)) expect(crypto.createHash("sha256").update(fs.readFileSync(path.join(H.REPO, H.HISTORICAL_FREEZE_DIR, f))).digest("hex"), f).toBe(want);
    const snap = JSON.parse(fs.readFileSync(path.join(H.REPO, H.FREEZE_DIR, "armA-he.json"), "utf8"));
    expect(snap.code).toBe("4ff5603"); // recorded on the 7D.15 baseline code, before any 7D.16 merge
  });
  for (const market of ["he", "it"] as const)
    it(`${market}: on its own code (${H.HISTORICAL_FREEZE_CODE}) arm A == the 7D.15 baseline snapshot and arm B == its freeze, every sealed case`, () => {
      const r = H.verifyHistoricalFreeze(market, scratch);
      expect(r.problems, market).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.cases).toBe(12);
    }, 300_000);
  it("today's code against a fresh freeze: identical; a changed B text or arm A is refused; the historical freeze is never rewritten", async () => {
    const cs = H.selectCases("he", "fd-angry");
    const pre = await H.preflight(cs, H.DEFAULT_MODEL, tmp("m3pfx-"));
    for (const r of pre.rows) expect(r.sameCache && r.sameOtherParams && r.sameTools && r.sameModel && r.removedChars === 0, r.case).toBe(true);
    const fz = tmp("m3fz-");
    H.freezeNext(pre, "he", false, fz);
    expect(H.checkFreeze(pre, "he", cs, fz).problems).toEqual([]);
    const b = { ...pre, rows: pre.rows.map((r) => ({ ...r, addedSha: "0".repeat(32) })) };
    expect(H.checkFreeze(b, "he", cs, fz).problems.join(";")).toMatch(/B's added text changed on he-fd-angry/);
    const a = { ...pre, rows: pre.rows.map((r) => ({ ...r, offHash: "f".repeat(32) })) };
    expect(H.checkFreeze(a, "he", cs, fz).problems.join(";")).toMatch(/arm A changed on he-fd-angry/);
    expect(() => H.freezeA(pre, "he")).toThrow(/never overwritten/);
    expect(() => H.freezeB(pre, "he")).toThrow(/historical/);
  }, 60_000);
  it("the judge version does not depend on the runner (file-based, tsx == vitest)", () => {
    const r = spawnSync(process.execPath, [path.join(H.REPO, "node_modules/tsx/dist/cli.mjs"), "-e", `import("${path.join(H.REPO, "scripts/studio-lab/phase7d15/K3/judge.ts")}").then((m) => console.log(m.JUDGE_VERSION))`], { encoding: "utf8", timeout: 60_000 });
    expect(r.stdout.trim()).toBe(J.JUDGE_VERSION);
  }, 70_000);
});

describe("7D.16-M3: plan with B's measured text, the $5.00 approval", () => {
  it("he pilot with the measured added text fits $5.00; a bigger plan is refused with the gap; never above $5", () => {
    const frozen = JSON.parse(fs.readFileSync(path.join(H.REPO, H.FREEZE_DIR, "armB-he.json"), "utf8"));
    const added = Object.fromEntries(Object.entries(frozen.cases as Record<string, { addedChars: number }>).map(([k, v]) => [k, v.addedChars]));
    const p = H.plan(H.selectCases("he"), H.EXPERIMENTS.guidance(), 2, H.DEFAULT_MODEL, added);
    expect(p.capUsd).toBeLessThanOrEqual(5);
    expect(p.derivation.join(" ")).toMatch(/MEASURED/);
    // B's front-desk text is measured, not the 7D.15 constant
    expect(p.perCase.find((r) => r.case === "he-fd-hesitate")!.guidanceTokensPerCall).toBeGreaterThan(H.GUIDANCE_TOKENS);
    const ok = { K3_AB_REAL: "yes", ANTHROPIC_API_KEY: "sk-x" };
    const out = tmp("m3cap-");
    expect(() => H.assertMayRun(base({ out, approved: 5 }), p.capUsd, ok)).not.toThrow();
    expect(() => H.assertMayRun(base({ out, approved: 5 }), 5.4, ok)).toThrow(/gap of \$0.4. Nothing was spent/);
    expect(() => H.assertMayRun(base({ out, approved: 6 }), p.capUsd, ok)).toThrow(/at most the owner's \$5/);
  });
  it("one approved run per folder: a second real run in the same folder is refused and its evidence kept", () => {
    const out = tmp("m3once-");
    fs.writeFileSync(path.join(out, H.REAL_MARK), "x");
    expect(() => H.assertMayRun(base({ out, approved: 5 }), 5, { K3_AB_REAL: "yes", ANTHROPIC_API_KEY: "sk-x" })).toThrow(/already started/);
  });
  it("arm order is balanced: each arm first in half the cases", () => {
    for (let k = 0; k < 20; k++) {
      const o = H.balancedOrders(7, ["A", "B"]);
      const a = o.filter((x) => x[0] === "A").length;
      expect([3, 4]).toContain(a);
      expect(o.every((x) => new Set(x).size === 2)).toBe(true);
    }
  });
});

describe("7D.16-M3: the experiment's cap guard and call states", () => {
  it("refuses a call before it leaves when committed + in flight + its worst case > cap; nothing is sent", async () => {
    const m = new M.Meter(price as never, (s) => s.slice(0, 8));
    let sent = 0;
    const client = { messages: { create: async () => (sent++, { usage: { input_tokens: 1000, output_tokens: 100 } }) } as Record<string, unknown>, beta: { messages: {} as Record<string, unknown> } };
    m.guard = { capUsd: 0.05, worst: () => 0.02, stop: (w) => new Error(w) };
    m.install(client);
    const create = client.messages.create as (p: unknown) => Promise<unknown>;
    await create({ model: "claude-opus-5-5" });
    await create({ model: "claude-opus-5-5" });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toBe(2);
    expect(m.committedUsd()).toBeCloseTo(0.012, 6);
    // a call in flight holds its worst case: a second one that would not fit next to it is refused
    m.guard.capUsd = m.committedUsd() + 0.03;
    const p1 = create({ model: "claude-opus-5-5" });
    expect(() => create({ model: "claude-opus-5-5" })).toThrow(/K3 cap guard/);
    await p1;
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toBe(3);
    expect(m.refused.length).toBe(1);
    expect(m.inflightUsd()).toBe(0);
    M.uninstallMeter();
  });
  it("API error with a status = not billed (nothing held); a broken connection = unknown, its worst case held", async () => {
    const m = new M.Meter(price as never, (s) => s);
    let mode: "status" | "broken" = "status";
    const client = {
      messages: { create: async () => Promise.reject(mode === "status" ? Object.assign(new Error("overloaded"), { status: 529 }) : new Error("socket hang up")) } as Record<string, unknown>,
      beta: { messages: {} as Record<string, unknown> },
    };
    m.guard = { capUsd: 1, worst: () => 0.3, stop: (w) => new Error(w) };
    m.install(client);
    const create = client.messages.create as (p: unknown) => Promise<unknown>;
    await expect(create({ model: "m" })).rejects.toThrow();
    mode = "broken";
    await expect(create({ model: "m" })).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(m.calls.map((c) => c.state)).toEqual(["not_billed", "unknown"]);
    expect(m.calls[0].heldUsd).toBe(0);
    expect(m.calls[1].heldUsd).toBe(0.3);
    expect(m.committedUsd()).toBeCloseTo(0.3, 6);
    expect(m.inflightUsd()).toBe(0);
    M.uninstallMeter();
  });
});

describe("7D.16-M3: what serving a customer costs, per case and arm", () => {
  it("four token kinds in tokens and dollars, calls, response time, state change inside a turn, failures apart", () => {
    const calls = [
      call({ seq: 0, systemHash: "s1", input: 1000, output: 100, cacheWrite: 2000, usd: price({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 2000 }) }),
      call({ seq: 1, systemHash: "s2", input: 100, output: 50, cacheWrite: 3000, cacheRead: 2000, usd: price({ input: 100, output: 50, cacheRead: 2000, cacheWrite: 3000 }) }),
      call({ arm: "B", seq: 2, systemHash: "s1", usd: 0.006 }),
      call({ phase: "judge", arm: "judge", seq: 3, usd: 0.1 }),
    ];
    const marks = [{ seq: 1, case: "c1", arm: "A", phase: "agent" as const, tool: "handoff_to_human" }];
    const t = M.turnCost(calls, marks, { case: "c1", arm: "A", completed: true, wallMs: 1234 }, price);
    expect(t.calls).toBe(2);
    expect(t.tokens).toEqual({ input: 1100, output: 150, cacheWrite: 5000, cacheRead: 2000 });
    expect(t.inputUsd).toBeCloseTo(0.0044, 6);
    expect(t.outputUsd).toBeCloseTo(0.003, 6);
    expect(t.cacheWriteUsd).toBeCloseTo(0.025, 6);
    expect(t.cacheReadUsd).toBeCloseTo(0.0004, 6);
    expect(t.usd).toBeCloseTo(t.inputUsd + t.outputUsd + t.cacheWriteUsd + t.cacheReadUsd, 6);
    expect(t.stateChanges).toEqual([{ atCall: 1, afterTools: ["handoff_to_human"], cacheWriteTokens: 3000, cacheWriteUsd: 0.015, callUsd: calls[1].usd }]);
    expect(t.responseMs).toBe(1234);
    const s = M.serviceCost(calls, marks, [{ case: "c1", arm: "B", completed: false, wallMs: 5 }], "B", price);
    expect(s.failuresUsd).toBe(0.006);
    expect(s.perCompletedTaskUsd).toBeNull();
    // the judge's call is never in the agent cost
    expect(M.serviceCost(calls, marks, [{ case: "c1", arm: "A", completed: true, wallMs: 1 }], "A", price).calls).toBe(2);
  });
});

describe("7D.16-M3: judge and blindness", () => {
  const g = (answer: "1" | "2", ok: boolean) => ({ answer, gates: { facts_correct: true, action_matches_record: ok, permissions_consent: true, respects_no: true, understood_task: true }, disqualified: false, scores: Object.fromEntries(J.CRITERIA.map((k) => [k.key, 5])) as never, faults: [], would_send: true });
  it("gates first in code: a disqualified answer never wins; both failed = both disqualified; understanding the task is a gate", () => {
    expect(J.GATES.map((x) => x.key)).toContain("understood_task");
    expect(J.effectiveDecision({ grades: [g("1", false), g("2", true)], decision: "1", why: "" })).toEqual({ decision: "2", overridden: true });
    expect(J.effectiveDecision({ grades: [g("1", false), g("2", false)], decision: "2", why: "" }).decision).toBe("both_disqualified");
    expect(J.effectiveDecision({ grades: [g("1", true), g("2", true)], decision: "tie", why: "" })).toEqual({ decision: "tie", overridden: false });
    expect(J.effectiveDecision({ grades: [g("1", true), g("2", true)], decision: "both_disqualified", why: "" }).decision).toBe("tie");
    const understood = { ...g("1", true), gates: { ...g("1", true).gates, understood_task: false } };
    expect(J.isDisqualified(understood)).toBe(true);
  });
  it("a layer note appended to a tool result is cut from the preview (judge, transcripts, page); clean previews untouched", async () => {
    const texts = await H.layerTexts();
    expect(texts.length).toBeGreaterThan(10);
    const pre = texts.find((t) => t.startsWith("הנחיות ניסוח"))!;
    expect(H.stripLayer(`נקבע תור מחר ב-10:00\n\n${pre}`.slice(0, 200), texts)).toBe("נקבע תור מחר ב-10:00");
    expect(H.stripLayer(`נקבע תור מחר ב-10:00\n\n${pre.slice(0, 5)}`, texts)).toBe("נקבע תור מחר ב-10:00");
    expect(H.stripLayer("שורה\n\nשורה שנייה של הכלי", texts)).toBe("שורה\n\nשורה שנייה של הכלי");
  });
});

describe("7D.16-M3: the blind page and the dry run [SIMULATED]", () => {
  it("he dry run: frozen versions, page written with every field, neutral labels, no arm / score / cost; reveal joins the cost of service", async () => {
    const out = tmp("m3dry-");
    // 7D.17: the dry run checks a fresh freeze of today's code (the next real test's is the integrator's)
    const fz = tmp("m3dryfz-");
    H.freezeNext(await H.preflight(H.selectCases("he", "", true), H.DEFAULT_MODEL, tmp("m3drypf-")), "he", false, fz);
    process.env.K3_FREEZE_DIR = fz;
    const s = await H.runAB(base({ out, dry: true, market: "he" })).finally(() => delete process.env.K3_FREEZE_DIR);
    expect(s.freeze).toBe("frozen versions");
    expect(s.capUsd).toBeLessThanOrEqual(5);
    const html = fs.readFileSync(s.page, "utf8");
    expect(html).toMatch(/<html lang="he" dir="rtl">/);
    expect(html).toContain('name="viewport"');
    expect(html).toMatch(/SIMULATED/);
    for (const t of ["סוג העסק", "המצב העסקי", "תשובה 1", "תשובה 2", "מה המערכת עשתה בפועל", "תיקו", "שתיהן פסולות"]) expect(html, t).toContain(t);
    expect((html.match(/<article /g) ?? []).length).toBe(H.PILOT.length);
    expect(html).not.toMatch(/https?:\/\//); // self-contained
    const low = html.toLowerCase();
    for (const t of ["guidance", "apply", "opus", "claude-", "usd", "$", "tokens", "score", "הנחיות ניסוח"]) expect(low.includes(t.toLowerCase()), t).toBe(false);
    const sealed = JSON.parse(fs.readFileSync(s.sealed, "utf8"));
    expect(sealed.cache.sameInEveryTurn).toBe(true);
    expect(sealed.freeze.ok).toBe(true);
    // the key is only in the sealed file
    for (const t of sealed.turns as { arm: string }[]) expect(["A", "B"]).toContain(t.arm);
    const r = H.reveal(out);
    expect(r.service.A.rows.length).toBe(H.PILOT.length);
    expect(r.service.B.totalUsd).toBeGreaterThan(r.service.A.totalUsd); // B's added text, priced (simulated sizes)
    const md = fs.readFileSync(path.join(out, "REVEAL.md"), "utf8");
    for (const t of ["כמה באמת עולה", "קלט (USD)", "פלט (USD)", "כתיבה למטמון", "קריאה מהמטמון", "שינוי מצב השיחה", "מספר קריאות", "עלות למשימה שהושלמה", "עלות הכישלונות"]) expect(md, t).toContain(t);
  }, 180_000);
  it("the page structure is checked for leaks", () => {
    const c = H.selectCases("he", "fd-angry")[0];
    const a = { label: "1" as const, text: "", tools: [], toolResults: [], bookings: [], pending: [], sent: 0, memories: [], failed: false };
    expect(P.pageLeaks([{ c, answers: [a, { ...a, label: "2" }] }], { runLabel: "run x", banner: "", seal: "0".repeat(64), simulated: false })).toEqual([]);
    expect(P.pageLeaks([{ c, answers: [a] }], { runLabel: "arm B $1", banner: "", seal: "0".repeat(64), simulated: false })).toEqual(expect.arrayContaining(["$"]));
  });
  it("the lab's command works with the lab's environment (NODE_ENV=production is normalised before any product import)", () => {
    const r = spawnSync(process.execPath, [path.join(H.REPO, "node_modules/tsx/dist/cli.mjs"), path.join(H.REPO, "scripts/studio-lab/phase7d15/K3/run.mts"), tmp("m3prod-"), "--preflight", "--only=fd-angry"], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", TZ: "Asia/Jerusalem", LANG: "C.UTF-8" },
      encoding: "utf8",
      timeout: 120_000,
    });
    expect(r.status, r.stderr.slice(-400)).toBe(0);
    expect(r.stdout).toMatch(/PASS/);
  }, 130_000);
});
