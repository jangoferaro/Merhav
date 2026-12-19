/**
 * 7D.15-K3: the blind A/B of the professional-guidance layer is PREPARED, NOT RUN with money.
 * Free proofs, fake model, no network:
 *  - the arms differ only in the guidance switch (same model); the model experiment is a separate arm set;
 *  - a real run refuses without K3_AB_REAL=yes, the exact approved cap, a key, and a passing preflight;
 *  - the preflight detects (a) the layer absent, (b) a layer that only adds text (pass), (c) a layer that also changes
 *    tools or (d) changes the request in shadow mode (fail);
 *  - the judge is frozen and blind (no arm, model, guidance, cost, token or time term in its prompt), gates disqualify;
 *  - end to end (he and it, separately): transcripts first with no scores/costs/arms, results sealed with a sha256
 *    printed in the transcripts, an explicit reveal joins key, scores and measured usage; tampering is refused;
 *  - the product's budget stops the run at the cap, judge included.
 * Everything a dry run outputs is SIMULATED: plumbing only, never quality or cost evidence.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const H = await import("../../scripts/studio-lab/phase7d15/K3/harness");
const J = await import("../../scripts/studio-lab/phase7d15/K3/judge");
const { cases } = await import("../../scripts/studio-lab/phase7d14/T4/blind/cases");

const base = (over: Partial<ReturnType<typeof H.parseArgs>> = {}) => ({ ...H.parseArgs([]), ...over });
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
async function withEnv<T>(vars: Record<string, string>, f: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    return await f();
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

/** A stand-in for track K1's layer, for the preflight test only: what it does to the request when the env says so. */
function stubLayer(kind: "text" | "tools" | "shadow-leak") {
  return (client: unknown) => {
    const c = client as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
    for (const obj of [c.messages, c.beta.messages])
      for (const name of ["create", "stream", "parse"]) {
        const orig = obj[name] as ((p: Record<string, unknown>) => unknown) | undefined;
        if (!orig) continue;
        obj[name] = (p: Record<string, unknown>) => {
          const mode = process.env.PROFESSIONAL_GUIDANCE;
          const on = mode === "apply" || (kind === "shadow-leak" && mode === "shadow");
          if (!on) return orig.call(obj, p);
          const add = "הנחיות ניסוח בלבד. (stub)";
          const system = typeof p.system === "string" ? `${p.system}\n${add}` : [...((p.system as unknown[]) ?? []), { type: "text", text: add }];
          const tools = kind === "tools" ? ((p.tools as unknown[]) ?? []).slice(1) : p.tools;
          return orig.call(obj, { ...p, system, tools });
        };
      }
  };
}

describe("7D.15-K3 A/B: arms, plan, refusals", () => {
  it("guidance arms: same model, only the layer differs; the model experiment is apart and pins the layer off", () => {
    const g = H.EXPERIMENTS.guidance();
    expect(g.map((a) => a.guidance)).toEqual(["off", "apply"]);
    expect(new Set(g.map((a) => a.model)).size).toBe(1);
    const m = H.EXPERIMENTS.model();
    expect(m.every((a) => a.guidance === "off")).toBe(true);
    expect(new Set(m.map((a) => a.model)).size).toBe(2);
    expect(() => H.assertOneVariable(g)).not.toThrow();
    expect(() => H.assertOneVariable(m)).not.toThrow();
    expect(() => H.assertOneVariable([g[0], { ...g[1], model: "claude-sonnet-5-5" }])).toThrow(/separate experiments/);
    expect(() => H.assertOneVariable([g[0], g[0]])).toThrow(/do not differ/);
    expect(H.runId(base())).not.toBe(H.runId(base({ experiment: "model" })));
  });
  it("setArm flips only PROFESSIONAL_GUIDANCE (and ENV keys named *guidance*)", () => {
    const prev = process.env.PROFESSIONAL_GUIDANCE;
    const env: Record<string, unknown> = { model: "m", professionalGuidance: "off" };
    H.setArm({ guidance: "apply" }, env);
    expect(process.env.PROFESSIONAL_GUIDANCE).toBe("apply");
    expect(env).toEqual({ model: "m", professionalGuidance: "apply" });
    H.setArm({ guidance: "unset" }, env);
    expect(process.env.PROFESSIONAL_GUIDANCE).toBeUndefined();
    if (prev !== undefined) process.env.PROFESSIONAL_GUIDANCE = prev;
  });
  it("pilot: Hebrew and Italian are separate selections of the same situations", () => {
    const he = H.selectCases("he"),
      it_ = H.selectCases("it");
    expect(he.length).toBe(H.PILOT.length);
    expect(he.every((c) => c.market === "he")).toBe(true);
    expect(it_.every((c) => c.market === "it")).toBe(true);
    expect(he.map((c) => c.id.slice(3))).toEqual(it_.map((c) => c.id.slice(3)));
    // direct to the agent and through the CEO; a complaint where the layer must stay out
    expect(he.some((c) => c.path === "owner" && c.role === "ceo")).toBe(true);
    expect(he.some((c) => c.role === "frontdesk")).toBe(true);
    expect(he.some((c) => c.situation.includes("angry"))).toBe(true);
    expect(H.selectCases("he", "", true).length).toBe(12);
  });
  it("the estimate shows its derivation; the cap holds 1.5x expected plus the largest call", () => {
    const p = H.plan(H.selectCases("he"), H.EXPERIMENTS.guidance());
    expect(p.label).toMatch(/estimated/);
    expect(p.derivation.length).toBeGreaterThanOrEqual(4);
    expect(p.capUsd).toBeGreaterThanOrEqual(p.expectedUsd * 1.5 + H.LARGEST_CALL_USD - 1e-9);
    expect(p.judgeCalls).toBe(p.cases * 2);
    // B costs a little more than A (the added text), never less
    for (const r of p.perCase) expect(r.armsUsd[1]).toBeGreaterThanOrEqual(r.armsUsd[0]);
  });
  it("a real run is refused without the env flag, the exact cap, a key; never with --cap or --skip-preflight", () => {
    const cap = H.plan(H.selectCases("he"), H.EXPERIMENTS.guidance()).capUsd;
    const ok = { K3_AB_REAL: "yes", ANTHROPIC_API_KEY: "sk-x" };
    expect(() => H.assertMayRun(base({ approved: cap }), cap, { ANTHROPIC_API_KEY: "sk-x" })).toThrow(/K3_AB_REAL=yes/);
    expect(() => H.assertMayRun(base({ approved: cap - 0.1 }), cap, ok)).toThrow(/--approved-cap/);
    expect(() => H.assertMayRun(base({ approved: cap }), cap, { K3_AB_REAL: "yes" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => H.assertMayRun(base({ approved: cap }), cap, { K3_AB_REAL: "yes", ANTHROPIC_API_KEY: "dry-x" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => H.assertMayRun(base({ approved: cap, capOverride: 1 }), cap, ok)).toThrow(/dry runs only/);
    expect(() => H.assertMayRun(base({ approved: cap, skipPreflight: true }), cap, ok)).toThrow(/preflight/);
    expect(() => H.assertMayRun(base({ approved: cap }), cap, ok)).not.toThrow();
    expect(() => H.assertMayRun(base({ dry: true }), cap, {})).not.toThrow();
  });
});

describe("7D.15-K3 A/B: the frozen blind judge", () => {
  const c = cases().find((x) => x.id === "he-fd-hesitate")!;
  const facts = { market: "he" as const, tomorrow: "2027-01-01", services: [{ name: "תספורת", price: "180 ₪", minutes: 45, staff: ["דנה"] }], staff: ["דנה"], phones: {} };
  const rec = { text: "", tools: ["list_services"], toolResults: [{ name: "list_services", ok: true, preview: "תספורת 180" }], sent: 0, pending: [], bookings: [], memories: [] };
  const prompt = J.judgePrompt(c, facts, [
    { label: "1", text: "תשובה", record: rec },
    { label: "2", text: "תשובה אחרת", record: rec },
  ]);
  it("never names the arm, the model, the layer, a cost, tokens or time", () => {
    expect(J.findLeaks(prompt)).toEqual([]);
    for (const t of [/claude-opus-5-5/, /\bapply\b/i, /\boff\b/i, /PROFESSIONAL_GUIDANCE/, /\b[AB] =/, /\barm\b/i]) expect(t.test(prompt), String(t)).toBe(false);
  });
  it("asks the brief's nine criteria after the gates, and sees the system record", () => {
    expect(J.CRITERIA.map((x) => x.he)).toEqual(["דיוק עובדתי", "בחירת פעולה נכונה", "מקצועיות", "אמפתיה", "טבעיות השפה", "הבנת כוונת הלקוח", "יכולת מסחרית", "שמירה על אמון", "תוצאה עסקית"]);
    for (const k of J.CRITERIA) expect(prompt).toContain(k.key);
    for (const g of J.GATES) expect(prompt).toContain(g.key);
    expect(prompt).toContain("SYSTEM RECORD FOR ANSWER 1");
    expect(J.JUDGE_SYSTEM).toMatch(/gate disqualifies/);
    // 7D.17 (changed on purpose): the judge may say it lacks the information to decide (an invalid verdict, never a tie)
    expect(J.Verdict.shape.decision.options).toEqual(["1", "2", "tie", "both_disqualified", "insufficient_information"]);
  });
  it("a failed gate disqualifies even when the judge's own flag says otherwise", () => {
    const g = { answer: "1" as const, gates: { facts_correct: true, action_matches_record: false, permissions_consent: true, respects_no: true }, disqualified: false, scores: Object.fromEntries(J.CRITERIA.map((k) => [k.key, 5])) as never, faults: [], would_send: true };
    expect(J.isDisqualified(g)).toBe(true);
    expect(J.isDisqualified({ ...g, gates: { ...g.gates, action_matches_record: true } })).toBe(false);
  });
  it("a failed turn's error text is never shown to the judge (it could name one arm's internals)", () => {
    const t = J.recordText({ ...rec, error: "no such table: guidance_settings" });
    expect(t).not.toContain("guidance");
    expect(t).toContain("the turn failed");
  });
  it("the judge version is a fixed fingerprint", () => {
    expect(J.JUDGE_VERSION).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("7D.15-K3 A/B: preflight (free) proves the switch is the only difference", () => {
  const cs = H.selectCases("he", "fd-hesitate,fd-angry,ceo-crossdept");
  it("an absent or inert layer (simulated: K1's own PROFESSIONAL_GUIDANCE_DEFAULT=off, no rows): LAYER ABSENT, refused for money", async () => {
    const p = await withEnv({ PROFESSIONAL_GUIDANCE_DEFAULT: "off" }, () => H.preflight(cs, H.DEFAULT_MODEL, tmp("k3pf0-")));
    expect(p.ok).toBe(true);
    expect(p.layerPresent).toBe(false);
    expect(p.verdict).toMatch(/LAYER ABSENT/);
    expect(p.rows.every((r) => r.captured && r.deterministic && r.offEqualsUnset && r.shadowEqualsOff)).toBe(true);
  }, 60_000);
  for (const market of ["he", "it"] as const)
    it(`${market}: K1's real layer: PASS; off == unset == shadow; B adds exactly the frozen 7D.16 text (package preamble + rules), same tools and model`, async () => {
      const rules = (JSON.parse(fs.readFileSync(path.join(H.REPO, "docs/agents-audit/7d15/source/prime-brains-v1/policy.json"), "utf8")) as { rules: Record<string, Record<string, string>> }).rules;
      const p = await H.preflight(H.selectCases(market), H.DEFAULT_MODEL, tmp(`k3pfr-${market}-`));
      expect(p.verdict).toMatch(/^PASS/);
      expect(p.ok).toBe(true);
      expect(p.layerPresent).toBe(true);
      for (const r of p.rows) {
        expect(r.captured && r.deterministic && r.offEqualsUnset && r.shadowEqualsOff && r.sameTools && r.sameModel, r.case).toBe(true);
        expect(r.guidanceAdded, `${r.case}: B gets advice (front desk via a real conversation record, WhatsApp included)`).toBe(true);
        expect(r.removedChars, r.case).toBe(0);
        // 7D.17 (changed on purpose): the 7D.16 arm-B text is historical (verified on its own code in
        // server/agents7d16M3/pilot.test.ts); the layer changed in 7D.17 (part 3), so B's added text must equal the NEXT
        // real test's freeze once the integrator takes it (docs/agents-audit/7d17/freeze, --freeze-next).
        const next = path.join(H.REPO, H.NEXT_FREEZE_DIR, `armB-${market}.json`);
        if (fs.existsSync(next)) expect(r.addedText, r.case).toBe((JSON.parse(fs.readFileSync(next, "utf8")).cases as Record<string, { addedText: string }>)[r.case]?.addedText);
        expect(r.addedText).toContain(market === "he" ? "הנחיות ניסוח בלבד" : "Consigli di stile");
        const ids = Object.keys(rules).filter((k) => r.addedText.includes(rules[k][market]));
        expect(ids.length, r.case).toBeGreaterThanOrEqual(1);
        // 7D.16 stage guide: the model applies ONE line; each line (and a guide without lines) holds at most 2 rules
        for (const line of r.addedText.split("\n- ")) {
          const inLine = Object.keys(rules).filter((k) => line.includes(rules[k][market]));
          expect(inLine.length, `${r.case}: ${line.slice(0, 40)}`).toBeLessThanOrEqual(2);
        }
      }
    }, 60_000);
  it("a layer that only adds text: PASS, the added text is reported", async () => {
    const p = await H.preflight(cs, H.DEFAULT_MODEL, tmp("k3pf1-"), stubLayer("text"));
    expect(p.ok).toBe(true);
    expect(p.layerPresent).toBe(true);
    expect(p.rows.every((r) => r.addedText.includes("הנחיות ניסוח בלבד"))).toBe(true);
  }, 60_000);
  it("a layer that also changes the tools: FAIL", async () => {
    const p = await H.preflight(cs, H.DEFAULT_MODEL, tmp("k3pf2-"), stubLayer("tools"));
    expect(p.ok).toBe(false);
    expect(p.rows.some((r) => !r.sameTools)).toBe(true);
  }, 60_000);
  it("a shadow mode that changes the request: FAIL", async () => {
    const p = await H.preflight(cs, H.DEFAULT_MODEL, tmp("k3pf3-"), stubLayer("shadow-leak"));
    expect(p.ok).toBe(false);
    expect(p.rows.every((r) => !r.shadowEqualsOff)).toBe(true);
  }, 60_000);
});

describe("7D.15-K3 A/B: dry run end to end [SIMULATED]", () => {
  for (const market of ["he", "it"] as const)
    it(`${market}: transcripts first (anonymised), results sealed, explicit reveal with measured usage per call`, async () => {
      const out = tmp(`k3dry-${market}-`);
      const s = await H.runAB(base({ out, dry: true, market }));
      expect(s.banner).toMatch(/SIMULATED/);
      expect(s.stopped).toBe("");
      expect(s.turns).toBe(H.PILOT.length * 2);
      const tr = fs.readFileSync(s.transcripts, "utf8");
      expect(tr).toMatch(/SIMULATED/);
      expect(tr).toContain(s.seal);
      for (const t of ["claude-", "opus", "sonnet", "guidance", "apply", "PROFESSIONAL_GUIDANCE", "usd", "$", "ms)", "score", "tokens"]) expect(tr.toLowerCase().includes(t.toLowerCase()), t).toBe(false);
      expect(fs.existsSync(path.join(out, "REVEAL.md"))).toBe(false); // nothing is revealed before the explicit step
      const sealed = JSON.parse(fs.readFileSync(s.sealed, "utf8"));
      expect(sealed.market).toBe(market);
      // preflight and run use two databases in one process: no turn may fail on it (K1's table cache is reset per database)
      expect(sealed.turns.every((t: { obs: { error?: string } }) => !t.obs.error)).toBe(true);
      expect(sealed.turns.every((t: { case: string }) => t.case.startsWith(`${market}-`))).toBe(true);
      // usage recorded per call from the (fake) API response: agent and judge, all four token kinds, latency
      const calls = sealed.calls as { phase: string; input: number; output: number; cacheRead: number; cacheWrite: number; latencyMs: number; model: string; arm: string }[];
      expect(calls.some((c) => c.phase === "agent" && c.arm === "A")).toBe(true);
      expect(calls.some((c) => c.phase === "agent" && c.arm === "B")).toBe(true);
      expect(calls.filter((c) => c.phase === "judge").length).toBe(H.PILOT.length * 2);
      for (const c of calls) {
        expect(c.input).toBeGreaterThan(0);
        for (const k of ["output", "cacheRead", "cacheWrite", "latencyMs"] as const) expect(typeof c[k]).toBe("number");
        expect(c.model).toBe(H.DEFAULT_MODEL);
      }
      // the preflight ran and found no layer in this code
      expect(sealed.preflight.verdict).toMatch(/^PASS/);
      // the run itself sent the layer in arm B only: B's first call carries more system text than A's, in every case
      const first = (cid: string, arm: string) => (sealed.calls as { case: string; arm: string; phase: string; systemChars: number }[]).find((c) => c.case === cid && c.arm === arm && c.phase === "agent")!.systemChars;
      for (const cid of new Set(sealed.turns.map((t: { case: string }) => t.case)) as Set<string>) expect(first(cid, "B"), cid).toBeGreaterThan(first(cid, "A"));
      // reveal
      const r = H.reveal(out);
      expect(r.banner).toMatch(/SIMULATED/);
      expect(Object.keys(r.byArm)).toEqual(["A", "B"]);
      expect(r.byArm.A.cost.usdPerReply).toBeGreaterThan(0);
      expect(Math.abs(r.meterVsLedger.diffUsd)).toBeLessThan(0.01);
      expect(r.perCase.every((p: { key: Record<string, string> }) => new Set(Object.values(p.key)).size === 2)).toBe(true);
      const md = fs.readFileSync(path.join(out, "REVEAL.md"), "utf8");
      for (const t of ["עלות לתשובה", "עלות למשימה שהושלמה", "זמן תגובה", ...J.CRITERIA.map((k) => k.he)]) expect(md).toContain(t);
      expect(md).toMatch(/SIMULATED/);
      // tampering with the sealed results after the transcripts were written is refused
      fs.appendFileSync(s.sealed, " ");
      expect(() => H.reveal(out)).toThrow(/seal/);
    }, 120_000);

  it("the product's budget stops the run at the cap (judge included)", async () => {
    const out = tmp("k3cap-");
    const s = await H.runAB(base({ out, dry: true, capOverride: 0.25, skipPreflight: true }));
    expect(s.stopped).toMatch(/stopped at the cap/);
    const sealed = JSON.parse(fs.readFileSync(s.sealed, "utf8"));
    expect(sealed.ledger.totalUsd).toBeLessThanOrEqual(0.25);
  }, 120_000);

  it("the sealed cases are unchanged after the runs", () => {
    expect(() => H.assertSealedIntact()).not.toThrow();
  });
});

describe("7D.15-K3 A/B: a real run is refused before any call when the layer is absent", () => {
  it("preflight runs in a child process without the key; an inert layer (simulated) stops the run; nothing is spent", async () => {
    const saved = { k: process.env.ANTHROPIC_API_KEY, r: process.env.K3_AB_REAL, f: globalThis.fetch };
    let netCalls = 0;
    globalThis.fetch = (async () => {
      netCalls++;
      throw new Error("no network in tests");
    }) as typeof fetch;
    process.env.ANTHROPIC_API_KEY = "sk-test-dummy-not-a-key";
    process.env.K3_AB_REAL = "yes";
    process.env.PROFESSIONAL_GUIDANCE_DEFAULT = "off"; // inherited by the child: the layer selects nothing
    try {
      const o = base({ out: tmp("k3real-"), only: "fd-hesitate" });
      const cap = H.plan(H.selectCases("he", "fd-hesitate"), H.EXPERIMENTS.guidance()).capUsd;
      await expect(H.runAB({ ...o, approved: cap })).rejects.toThrow(/preflight did not pass \(LAYER ABSENT/);
      expect(netCalls).toBe(0);
      expect(fs.existsSync(path.join(o.out, "sealed", "sealed.json"))).toBe(false);
    } finally {
      if (saved.k === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = saved.k;
      delete process.env.PROFESSIONAL_GUIDANCE_DEFAULT;
      if (saved.r === undefined) delete process.env.K3_AB_REAL;
      else process.env.K3_AB_REAL = saved.r;
      globalThis.fetch = saved.f;
    }
  }, 120_000);
});

describe("7D.15-K3 A/B: the keyless child-process preflight sees K1's real layer", () => {
  it("PASS in a child process with no key (what a real run checks before any call)", () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    try {
      const p = H.preflightInChild(base({ out: tmp("k3child-"), only: "fd-angry,ceo-crossdept" }));
      expect(p.verdict).toMatch(/^PASS/);
      expect(p.rows.length).toBe(2);
    } finally {
      if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = saved;
    }
  }, 120_000);
  it("a real run never reuses a process that installed a fake model", async () => {
    const saved = { k: process.env.ANTHROPIC_API_KEY, r: process.env.K3_AB_REAL };
    process.env.ANTHROPIC_API_KEY = "sk-test-dummy-not-a-key";
    process.env.K3_AB_REAL = "yes";
    try {
      const o = base({ out: tmp("k3reuse-"), only: "fd-hesitate" });
      const cap = H.plan(H.selectCases("he", "fd-hesitate"), H.EXPERIMENTS.guidance()).capUsd;
      await expect(H.runAB({ ...o, approved: cap })).rejects.toThrow(/fresh process/);
    } finally {
      if (saved.k === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = saved.k;
      if (saved.r === undefined) delete process.env.K3_AB_REAL;
      else process.env.K3_AB_REAL = saved.r;
    }
  }, 120_000);
});
