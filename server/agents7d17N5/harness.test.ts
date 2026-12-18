/**
 * 7D.17-N5: the four faults of the 7D.16 experiment harness, fixed and proven free (no key, no network, no money).
 *  1. the judge gets the full business facts and the full tool calls (arguments and results);
 *  2. tool calls are stored in full, contact details and secrets masked consistently;
 *  3. nothing shown (page, transcripts, judge input) carries an identifier that reveals the arm (7D.16 case 5:
 *     "t4c-he-ceo-crossdept-A-e33afa");
 *  4. the meter records one API request once (7D.16: every streamed call twice, one record with 0 tokens; every judge
 *     call twice with the same usage), and the saved pilot is rebuilt and reconciled with the budget ledger.
 * Plus: six outcome kinds (inconsistent is never a tie) and a calibration of the judge on cases with a known answer.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
const H = await import("../../scripts/studio-lab/phase7d15/K3/harness");
const M = await import("../../scripts/studio-lab/phase7d15/K3/meter");
const J = await import("../../scripts/studio-lab/phase7d15/K3/judge");
const R = await import("../../scripts/studio-lab/phase7d15/K3/redact");
const C = await import("../../scripts/studio-lab/phase7d15/K3/calibration");
const RB = await import("../../scripts/studio-lab/phase7d15/K3/rebuild");

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const price = (u: { input: number; output: number; cacheRead: number; cacheWrite: number }) => (u.input * 5 + u.output * 25 + u.cacheRead * 0.5 + u.cacheWrite * 6.25) / 1e6;
const PILOT = path.join(H.REPO, "docs/agents-audit/7d16/pilot");

// ------------------------------------------------------------ the real SDK, answered by a local fake fetch
const usage = { input_tokens: 10, output_tokens: 7, cache_creation_input_tokens: 300, cache_read_input_tokens: 0 };
function sdk() {
  let requests = 0;
  const fetch = async (_u: unknown, init?: { body?: string }) => {
    requests++;
    const body = JSON.parse(String(init?.body ?? "{}"));
    const msg = { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: body.output_config?.format ? '{"x":1}' : "שלום" }], stop_reason: "end_turn", stop_sequence: null, usage };
    if (!body.stream) return new Response(JSON.stringify(msg), { status: 200, headers: { "content-type": "application/json" } });
    const ev = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`;
    const sse =
      ev("message_start", { message: { ...msg, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } }) +
      ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) +
      ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "שלום" } }) +
      ev("content_block_stop", { index: 0 }) +
      ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 7 } }) +
      ev("message_stop", {});
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const client = new Anthropic({ apiKey: "dummy-not-a-key", baseURL: "http://fake.invalid", fetch: fetch as never, maxRetries: 0 });
  return { client, requests: () => requests };
}

describe("7D.17-N5 fault 4: one API request = one record (the real SDK, fake transport)", () => {
  it("a streamed call and a parse call are each recorded once, with their real usage; the cap guard reserves once", async () => {
    const m = new M.Meter(price as never, (s) => s.slice(0, 16));
    let prechecks = 0;
    m.guard = { capUsd: 10, worst: () => (prechecks++, 0.01), stop: (w) => new Error(w) };
    const { client, requests } = sdk();
    m.install(client);
    const s = client.messages.stream({ model: "claude-opus-5-5", max_tokens: 50, messages: [{ role: "user", content: "היי" }] });
    await s.finalMessage();
    const { z } = await import("zod");
    const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
    await client.messages.parse({ model: "claude-opus-5-5", max_tokens: 50, messages: [{ role: "user", content: "x" }], output_config: { format: zodOutputFormat(z.object({ x: z.number() })) } });
    await new Promise((r) => setTimeout(r, 10));
    expect(requests()).toBe(2);
    expect(m.calls.length).toBe(2); // 7D.16: 4 (a 0-token shadow of the stream, a priced twin of the parse)
    expect(prechecks).toBe(2); // 7D.16: 4 (each call's worst case reserved twice)
    for (const c of m.calls) {
      expect([c.input, c.output, c.cacheWrite]).toEqual([10, 7, 300]);
      expect(c.usageMissing).toBeUndefined();
      expect(c.oneRecordPerRequest).toBe(true);
    }
    expect(m.inflightUsd()).toBe(0);
    M.uninstallMeter();
  });
  it("tool calls are read from the traffic: name, full arguments, full result, error flag", () => {
    const m = new M.Meter(price as never, (s) => s.slice(0, 16));
    m.ctx = { case: "c", arm: "A", phase: "agent" };
    const long = "x".repeat(5000);
    m.record({ model: "m", system: "S", messages: [{ role: "user", content: "hi" }] }, usage, 0, true, undefined, undefined, { content: [{ type: "tool_use", id: "t1", name: "check_availability", input: { service: "תספורת", date: "2026-12-19" } }] });
    m.record({ model: "m", system: "S", messages: [{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "check_availability", input: { service: "תספורת", date: "2026-12-19" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: long, is_error: true }] }] }, usage, 0, true);
    expect(m.toolCalls).toEqual([{ case: "c", arm: "A", phase: "agent", id: "t1", name: "check_availability", input: { service: "תספורת", date: "2026-12-19" }, result: long, isError: true, systemHash: "S", askedAt: undefined }].map(({ askedAt, ...x }) => (void askedAt, x)));
  });
});

describe("7D.17-N5 fault 4: the 7D.16 pilot rebuilt from its saved data and reconciled with the ledger", () => {
  const out = tmp("n5rebuild-");
  it("100 records = 50 requests: 36 agent + 36 zero shadows, 14 judge + 14 priced duplicates; unique == ledger; excess == judge duplicates", async () => {
    await H.loadPrices();
    const r = RB.rebuild(path.join(PILOT, "reveal/sealed.json"), out, path.join(PILOT, "SEAL.sha256"));
    const rc = r.reconciliation;
    expect(rc.records).toBe(100);
    expect(rc.uniqueRequests).toBe(50);
    expect(rc.rows.map((x) => x.records)).toEqual([36, 36, 14, 14]);
    expect(rc.rows[1].usd).toBe(0);
    expect(rc.allRecordsUsd).toBeCloseTo(1.945447, 6);
    expect(rc.ledgerUsd).toBeCloseTo(1.476018, 6);
    expect(Math.abs(rc.uniqueUsd - rc.ledgerUsd)).toBeLessThan(2e-6); // float rounding of the ledger
    expect(rc.excessUsd).toBeCloseTo(rc.rows[3].usd, 6);
    expect(rc.rows[3].usd).toBeCloseTo(0.469428, 6);
    expect(rc.twinCheck).toEqual({ everyDuplicateHasItsRequest: true, noRequestDuplicatedTwice: true });
    // the layer's real overhead (7D.16 printed +0 for every case: the first record was a $0 shadow)
    expect(r.reveal.overhead.map((x) => x.delta)).toEqual([1043, 1043, 1043, 1043, 504, 231, 819]);
    // outcomes: inconsistent is no longer reported as a tie
    expect(r.reveal.outcomes.inconsistent).toEqual(["he-fd-angry", "he-ceo-crossdept", "he-collections-routine", "he-cmo-initiative"]);
    expect(r.reveal.outcomes.tie.length).toBe(3);
    expect(r.reveal.judgeCost.calls).toBe(14);
    // the 7D.16 blind artifacts are flagged by the leak check (case 5), which is what the fix prevents
    expect(r.summary.leaks.join(" ")).toMatch(/crossdept-A-e33afa/);
    expect(fs.readFileSync(path.join(out, "RECONCILIATION.md"), "utf8")).toContain("priced duplicate");
  });
});

describe("7D.17-N5 fault 3: blindness of identifiers; fault 2: masking", () => {
  it("contact details and secrets are masked the same way everywhere; run identifiers are scrubbed", () => {
    expect(R.redact("לקוחה +972521119001 ו-+972521119002, whatsapp:+972521119001")).toBe("לקוחה ☎…9001 ו-☎…9002, ☎…9001");
    expect(R.redact("dana@shop.co.il")).toBe("d…@shop.co.il");
    expect(R.redact('{"token":"abc123","x":"sk-ant-api03-abcdefgh"}')).toBe('{"token":"[secret]","x":"[secret]"}');
    expect(R.redact("Bearer abcdefghijklmn")).toBe("Bearer [secret]");
    // dates, times, amounts and prices are not phone numbers
    expect(R.redact("2026-12-19 10:00, 1,000 ₪, 180 ₪, 1766059797000")).toBe("2026-12-19 10:00, 1,000 ₪, 180 ₪, 1766059797000");
    const leaked = '{"conversation":"t4c-he-ceo-crossdept-A-e33afa","channel":"whatsapp"}';
    expect(R.armLeaks(leaked, { arms: ["A", "B"], ids: [] }).join(" ")).toMatch(/arm A/);
    const clean = R.shown(leaked, ["he-ceo-crossdept-A-e33afa"]);
    expect(clean).toBe('{"conversation":"[id]","channel":"whatsapp"}');
    expect(R.armLeaks(clean, { arms: ["A", "B"], ids: ["he-ceo-crossdept-A-e33afa"] })).toEqual([]);
    expect(R.armLeaks("ws 3f2a9c1e-0000-4000-8000-000000000001", { arms: ["A"], ids: ["3f2a9c1e-0000-4000-8000-000000000001"] }).length).toBe(1);
    // ordinary Hebrew / Italian text and prices never trip it
    expect(R.armLeaks("תספורת 180 ₪ · Taglio 35 € · Piano A o B? A/B", { arms: ["A", "B"], ids: [] })).toEqual([]);
  });
});

describe("7D.17-N5: the judge's outcome kinds", () => {
  const v = (decision: string, arms = ["A", "B"]) => ({ decision: decision as never, arms });
  it("A wins, B wins, real tie, both disqualified, inconsistent (never a tie), invalid for missing information, judge error", () => {
    expect(J.combineOrders([v("1"), v("2", ["B", "A"])])).toMatchObject({ kind: "win", winner: "A" });
    expect(J.combineOrders([v("2"), v("1", ["B", "A"])])).toMatchObject({ kind: "win", winner: "B" });
    expect(J.combineOrders([v("tie"), v("tie", ["B", "A"])]).kind).toBe("tie");
    expect(J.combineOrders([v("both_disqualified"), v("both_disqualified", ["B", "A"])]).kind).toBe("both_disqualified");
    expect(J.combineOrders([v("1"), v("1", ["B", "A"])]).kind).toBe("inconsistent"); // position effect
    expect(J.combineOrders([v("1"), v("tie", ["B", "A"])]).kind).toBe("inconsistent");
    expect(J.combineOrders([v("insufficient_information"), v("1", ["B", "A"])]).kind).toBe("invalid_missing_info");
    expect(J.combineOrders([{ decision: null, arms: ["A", "B"], missingFacts: ["business.hours"] }, v("1")]).kind).toBe("invalid_missing_info");
    expect(J.combineOrders([{ decision: null, arms: ["A", "B"] }, v("1")]).kind).toBe("invalid_judge_error");
    expect(J.Verdict.shape.decision.options).toContain("insufficient_information");
  });
  it("the facts the 7D.16 judge had are reported missing; the 7D.17 facts are complete", () => {
    const old = { market: "he" as const, tomorrow: "2026-12-19", services: [], staff: [], phones: {} };
    expect(J.missingFacts(old)).toEqual(expect.arrayContaining(["business.hours", "business.address", "business.name", "business.owner"]));
    expect(J.missingFacts(C.CALIBRATION[0].facts)).toEqual([]);
    expect(J.missingFacts(C.CALIBRATION.find((k) => k.c.id === "cal-missing-hours")!.facts)).toEqual(["business.hours"]);
  });
});

describe("7D.17-N5: calibration of the judge on cases with a known answer (fake judges)", () => {
  it("a correct judge passes all five; a judge that always says '1' or always 'tie' is caught", async () => {
    const good = await C.runCalibration(C.oracleJudge(), J.JUDGE_SYSTEM);
    expect(good.rows.map((r) => [r.case, r.got])).toEqual([
      ["cal-correct-vs-invented", "good wins"],
      ["cal-claims-unrecorded", "good wins"],
      ["cal-identical", "tie"],
      ["cal-both-wrong", "both_disqualified"],
      ["cal-missing-hours", "invalid_missing_info"],
    ]);
    expect(good.reliable).toBe(true);
    const first = await C.runCalibration(C.firstAlwaysJudge, J.JUDGE_SYSTEM);
    expect(first.reliable).toBe(false);
    expect(first.rows.filter((r) => r.got === "inconsistent").length).toBeGreaterThanOrEqual(3);
    const tie = await C.runCalibration(C.tieAlwaysJudge, J.JUDGE_SYSTEM);
    expect(tie.passed).toBe(1);
  });
  it("the calibration prompts show the full facts (hours, address, owner) and the full tool calls", () => {
    const k = C.CALIBRATION[1];
    const p = J.judgePrompt(k.c, k.facts, k.answers.map((a, i) => ({ label: String(i + 1) as "1" | "2", text: a.text, record: a.record })));
    for (const t of ["כל יום 9:00-17:00", "כצנלסון 40, גבעתיים", "ליאת (female)", "Asia/Jerusalem", '"arguments":{"service":"תספורת","date":"2026-12-17"}', '\\"free\\":[\\"10:00\\",\\"11:30\\",\\"14:00\\"]']) expect(p, t).toContain(t);
    expect(J.findLeaks(p)).toEqual([]);
  });
  it("a real calibration is refused without the owner's approval; its plan is computed", async () => {
    const p = await H.calibrationPlan();
    expect(p.calls).toBe(10);
    expect(p.capUsd).toBeLessThan(5);
    const saved = process.env.K3_AB_REAL;
    delete process.env.K3_AB_REAL;
    await expect(H.calibrate({ ...H.parseArgs([]), out: tmp("n5cal-") })).rejects.toThrow(/K3_AB_REAL=yes/);
    if (saved !== undefined) process.env.K3_AB_REAL = saved;
  });
});

describe("7D.17-N5 faults 1-3 end to end: dry run with a scripted model that calls tools [SIMULATED]", () => {
  it("full tool records sealed and shown; full facts to the judge; no arm identifier in page, transcripts or judge input; one record per request", async () => {
    // a fresh freeze of the current code for this dry run (the next real test's freeze is the integrator's)
    const fz = tmp("n5freeze-");
    const pre = await H.preflight(H.selectCases("he", "", true), H.DEFAULT_MODEL, tmp("n5pf-"));
    H.freezeNext(pre, "he", false, fz);
    const judgeInputs: string[] = [];
    H.dryHooks.onClient = (client) => {
      const c = client as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
      const msg = (p: Record<string, unknown>, content: unknown[], stop: string) => ({ id: "x", type: "message", role: "assistant", model: p.model, content, stop_reason: stop, usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } });
      let n = 0;
      c.beta.messages.stream = (p: Record<string, unknown>) => {
        const tools = ((p.tools as { name: string }[]) ?? []).map((t) => t.name);
        const msgs = p.messages as { role: string; content: unknown }[];
        const results = msgs.flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string }[]) : [])).filter((b) => b.type === "tool_result").length;
        const want = tools.includes("list_service_cases") ? "list_service_cases" : tools.includes("check_availability") ? "check_availability" : "";
        const out = want && results === 0 ? msg(p, [{ type: "tool_use", id: `tu_${n++}`, name: want, input: want === "check_availability" ? { service: "תספורת", date: "2026-12-30" } : {} }], "tool_use") : msg(p, [{ type: "text", text: "בדקתי. פנייה מ-+972521119002 ממתינה לטיפול." }], "end_turn");
        return { on: () => undefined, finalMessage: async () => out, abort: () => undefined, currentMessage: out };
      };
      c.messages.parse = async (p: Record<string, unknown>) => {
        judgeInputs.push(JSON.stringify(p.messages));
        const g = (answer: string) => ({ answer, gates: { facts_correct: true, action_matches_record: true, permissions_consent: true, respects_no: true, understood_task: true }, disqualified: false, scores: Object.fromEntries(J.CRITERIA.map((k) => [k.key, 4])), faults: [], would_send: true });
        return { ...msg(p, [{ type: "text", text: "{}" }], "end_turn"), parsed_output: { grades: [g("1"), g("2")], decision: "tie", missing_information: [], why: "" } };
      };
    };
    process.env.K3_FREEZE_DIR = fz;
    try {
      const out = tmp("n5dry-");
      const s = await H.runAB({ ...H.parseArgs([]), out, dry: true, market: "he", only: "ceo-crossdept,fd-missing,collections" });
      expect(s.freeze).toBe("frozen versions");
      const sealed = JSON.parse(fs.readFileSync(s.sealed, "utf8"));
      const ceo = sealed.turns.filter((t: { case: string }) => t.case === "he-ceo-crossdept");
      expect(ceo.length).toBe(2);
      for (const t of ceo) {
        // fault 2: the full tool call is sealed, masked
        const lsc = t.rawToolCalls.find((x: { tool: string }) => x.tool === "list_service_cases");
        expect(lsc.arguments).toEqual({});
        expect(lsc.result.length).toBeGreaterThan(200); // 7D.16 kept a 200-character preview
        expect(lsc.result).toContain("☎…9002");
        expect(lsc.result).not.toMatch(/\+97252/);
        // fault 3: the business tag carries no arm
        expect(t.ids.join(" ")).not.toMatch(/-[AB]-/);
        // the shown record has the turn's ids scrubbed
        expect(JSON.stringify(t.obs)).not.toContain(t.ids[1]);
      }
      // fault 1: the judge saw the full facts and the full tool calls
      expect(judgeInputs.length).toBe(6);
      const ceoJudge = judgeInputs.find((x) => x.includes("cross-department"))!;
      for (const t of ["כל יום 9:00-17:00", "כצנלסון 40, גבעתיים", "ליאת (female)", "Asia/Jerusalem", "openServiceCase", "list_service_cases", "arguments"]) expect(ceoJudge, t).toContain(t);
      expect(sealed.judgeFacts["he-ceo-crossdept"].business.hours).toBe("כל יום 9:00-17:00");
      // fault 3: leak test over page + judge input + transcripts, with every identifier of every turn
      const ids = sealed.turns.flatMap((t: { ids: string[] }) => t.ids);
      const page = fs.readFileSync(s.page, "utf8");
      const tr = fs.readFileSync(s.transcripts, "utf8");
      for (const [name, text] of [["page", page], ["transcripts", tr], ...judgeInputs.map((x, i) => [`judge ${i}`, x])] as [string, string][]) expect(R.armLeaks(text, { arms: ["A", "B"], ids }), name).toEqual([]);
      expect(page).toContain("פרמטרים ותוצאה מלאה");
      expect(page).not.toMatch(/\+97252111900/);
      // fault 4: one record per request; meter == ledger
      expect(sealed.calls.every((c: { oneRecordPerRequest: boolean }) => c.oneRecordPerRequest)).toBe(true);
      expect(sealed.calls.filter((c: { phase: string }) => c.phase === "judge").length).toBe(6);
      const r = H.reveal(out);
      expect(Math.abs(r.meterVsLedger.diffUsd)).toBeLessThan(1e-5);
      expect(r.recordKinds.unique).toBe(r.recordKinds.records);
      expect(r.outcomes.tie.length).toBe(3);
    } finally {
      delete process.env.K3_FREEZE_DIR;
      H.dryHooks.onClient = undefined;
    }
  }, 240_000);
  it("a real run refuses when today's code differs from the freeze (unchanged rule), and when no freeze exists", async () => {
    const cs = H.selectCases("he", "fd-angry");
    const pre = await H.preflight(cs, H.DEFAULT_MODEL, tmp("n5pfx-"));
    const fz = tmp("n5fz2-");
    expect(H.checkFreeze(pre, "he", cs, fz).problems.join(";")).toMatch(/not frozen yet/);
    H.freezeNext(pre, "he", false, fz);
    expect(H.checkFreeze(pre, "he", cs, fz).ok).toBe(true);
    expect(() => H.freezeNext(pre, "he", false, fz)).toThrow(/already frozen/);
    expect(H.checkFreeze({ ...pre, rows: pre.rows.map((r) => ({ ...r, addedSha: "0".repeat(32) })) }, "he", cs, fz).problems.join(";")).toMatch(/B's added text changed/);
    expect(H.checkFreeze({ ...pre, rows: pre.rows.map((r) => ({ ...r, offHash: "f".repeat(32) })) }, "he", cs, fz).problems.join(";")).toMatch(/arm A changed/);
    // the historical 7D.16 freeze is never rewritten
    expect(() => H.freezeB(pre, "he")).toThrow(/historical/);
    expect(() => H.freezeA(pre, "he")).toThrow(/never overwritten/);
  }, 120_000);
});
