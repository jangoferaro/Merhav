/**
 * 7D.14-T4: the blind real-model harness (scripts/studio-lab/phase7d14/T4/blind) is prepared, NOT run with money.
 * These tests prove, with a fake model and no network: it refuses a real run without the explicit env flag, the
 * owner's approved cap and a key; the judge never sees which arm wrote an answer; the whole pipeline executes end
 * to end (turns on the real product path, code checks, blind judge call, key apart); and the hard cap stops it.
 * A dry run's numbers are simulated: plumbing only, never quality evidence.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const H = await import("../../scripts/studio-lab/phase7d14/T4/blind/harness");
const { cases } = await import("../../scripts/studio-lab/phase7d14/T4/blind/cases");

const base = (over: Partial<ReturnType<typeof H.parseArgs>> = {}) => ({ ...H.parseArgs([]), ...over });

describe("7D.14-T4 blind harness: refusals and blindness", () => {
  const p = H.plan(H.selectCases({ only: "", limit: 0 }), H.DEFAULT_ARMS);
  it("covers the roles that carry most use and cost, in both markets", () => {
    const cs = cases();
    for (const role of ["frontdesk", "setter", "ceo", "collections", "reminders", "cmo"]) {
      expect(cs.filter((c) => c.role === role && c.market === "he").length).toBeGreaterThan(0);
      expect(cs.filter((c) => c.role === role && c.market === "it").length).toBeGreaterThan(0);
    }
    for (const s of ["missing information", "hesitating customer", "angry customer", "change of decision", "another agent's mistake", "cross-department", "business initiative", "learning from feedback"])
      expect(cs.some((c) => c.situation.includes(s)), s).toBe(true);
  });
  it("the cap holds the estimate with margin, and the estimate is labelled as such", () => {
    expect(p.capUsd).toBeGreaterThanOrEqual(p.expectedUsd * 1.5);
    expect(p.label).toMatch(/estimated/);
  });
  it("a real run is refused without T4_BLIND_REAL=yes, without the exact approved cap, and without a key", () => {
    expect(() => H.assertMayRun(base({ approved: p.capUsd }), p.capUsd, { ANTHROPIC_API_KEY: "sk-x" })).toThrow(/T4_BLIND_REAL=yes/);
    expect(() => H.assertMayRun(base({ approved: p.capUsd - 1 }), p.capUsd, { T4_BLIND_REAL: "yes", ANTHROPIC_API_KEY: "sk-x" })).toThrow(/--approved-cap/);
    expect(() => H.assertMayRun(base({ approved: p.capUsd }), p.capUsd, { T4_BLIND_REAL: "yes" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => H.assertMayRun(base({ approved: p.capUsd }), p.capUsd, { T4_BLIND_REAL: "yes", ANTHROPIC_API_KEY: "dry-x" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => H.assertMayRun(base({ approved: p.capUsd }), p.capUsd, { T4_BLIND_REAL: "yes", ANTHROPIC_API_KEY: "sk-x" })).not.toThrow();
    expect(() => H.assertMayRun(base({ dry: true }), p.capUsd, {})).not.toThrow();
  });
  it("the judge's prompt carries letters only: no model name, no arm", () => {
    const c = cases()[0];
    const prompt = H.judgePrompt(c, { market: "he", tomorrow: "2027-01-01", services: [], staff: [], phones: {} }, [{ letter: "A", text: "x" }, { letter: "B", text: "y" }]);
    for (const m of [...H.DEFAULT_ARMS, "opus", "sonnet", "haiku", "Opus", "Sonnet", "Haiku"]) expect(prompt).not.toContain(m);
  });
  it("letters are shuffled fairly (every arm gets letter A)", () => {
    const firsts = new Set(Array.from({ length: 200 }, () => H.shuffle(["x", "y", "z"])[0]));
    expect([...firsts].sort()).toEqual(["x", "y", "z"]);
  });
});

describe("7D.14-T4 blind harness: dry run end to end [SIMULATED]", () => {
  it("executes turns on the product path, code checks, one blind judge call per case; key apart; marked simulated", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "t4dry-"));
    const s = await H.runBlind(base({ out, dry: true, only: "fd-angry,collections,ceo-mistake" }));
    expect(s.banner).toMatch(/SIMULATED/);
    expect(s.stopped).toBe("");
    expect(s.spend).toMatch(/simulated/);
    const r = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8")) as { rows: { case: string; arm: string; letter: string; scores?: number[]; observed: { error?: string; text: string } }[] };
    expect(r.rows).toHaveLength(6 * 3);
    expect(r.rows.every((x) => !x.observed.error && x.observed.text)).toBe(true);
    // The judge call ran and its grades were joined back by letter (the fake answers schema-valid scores).
    expect(r.rows.some((x) => x.scores?.length)).toBe(true);
    const sheet = fs.readFileSync(path.join(out, "blind-sheet.md"), "utf8");
    for (const m of H.DEFAULT_ARMS) expect(sheet).not.toContain(m);
    const key = JSON.parse(fs.readFileSync(path.join(out, "blind-key.json"), "utf8")) as Record<string, Record<string, string>>;
    expect(Object.keys(key)).toHaveLength(6);
    expect(new Set(Object.values(key).flatMap((k) => Object.values(k)))).toEqual(new Set(H.DEFAULT_ARMS));
  }, 120_000);

  it("the hard cap stops the run before a call that could pass it", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "t4cap-"));
    const s = await H.runBlind(base({ out, dry: true, only: "ceo", capOverride: 0.3 }));
    expect(s.stopped).toMatch(/stopped at the cap/);
    expect(s.spentUsd).toBeLessThanOrEqual(0.3);
  }, 120_000);
});
