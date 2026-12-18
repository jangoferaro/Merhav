/**
 * 7D.17 N9: the 7D.16 Hebrew pilot, read back from its sealed record (docs/agents-audit/7d16/pilot/reveal/sealed.json).
 * No network, no money: arithmetic on what the run stored.
 *
 * Why the record holds 100 call rows for 50 model calls (read from the code, consistent with every row):
 *  - The K3 meter (scripts/studio-lab/phase7d15/K3/meter.ts) wraps `messages.create`, `messages.parse` and
 *    `messages.stream`. In the SDK, `messages.stream()` sends its request through `messages.create({stream: true})`
 *    (node_modules/@anthropic-ai/sdk/lib/MessageStream.js:171), so one streamed agent call is recorded twice: by the
 *    stream wrapper with the final usage, and by the create wrapper, which sees the raw stream object (no usage)
 *    -> a row with 0 tokens, $0 and the latency to the response headers (~0.5 s). 36 such rows.
 *  - `messages.parse()` is `this.create(...).then(parse)` (resources/messages/messages.js:297), so a judge call made
 *    with parse is recorded by the parse wrapper and again by the create wrapper, both with the full usage -> the same
 *    tokens and dollars twice. 14 judge calls -> 28 rows.
 *  - 36 agent calls x 2 + 14 judge calls x 2 = 100 rows; 36 + 14 = 50 calls.
 *  - Dollars: the 36 zero rows add $0; the 14 duplicated judge rows add the judge total once more:
 *    $1.0066 agent + 2 x $0.4694 judge = $1.9454 shown; $1.0066 + $0.4694 = $1.4760 real (= the budget ledger).
 *    The whole $0.4694 excess is the doubled judging.
 * The meter fix itself belongs to the harness track; this module only reads the stored rows.
 */
import fs from "node:fs";
import path from "node:path";

export const REPO = path.resolve(import.meta.dirname, "../..");
export const SEALED = "docs/agents-audit/7d16/pilot/reveal/sealed.json";

export type SealedCall = {
  case: string;
  arm: string;
  phase: "agent" | "judge";
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  latencyMs: number;
  usd: number;
  requestHash: string;
  systemChars: number;
  messageChars: number;
  toolNames: string[];
  ok: boolean;
  systemHash: string;
  seq: number;
  state: string;
};
export type Sealed = {
  plan: { perCase: { case: string; unit: string; armsUsd: number[]; judgeUsd: number }[]; expectedUsd: number; capUsd: number };
  calls: SealedCall[];
  turns: { case: string; arm: string; wallMs: number; obs: { tools: unknown[] } }[];
  ledger: { totalUsd: number };
};

export const loadSealed = (file = path.join(REPO, SEALED)): Sealed => JSON.parse(fs.readFileSync(file, "utf8"));

const tokens = (c: SealedCall) => c.input + c.output + c.cacheRead + c.cacheWrite;

export type Echo = { row: SealedCall; kind: "stream-create echo (no usage)" | "parse-create duplicate (same usage)" };

/**
 * Splits the stored rows into real calls and meter echoes.
 * Rule 1: a successful row with zero tokens of every kind is the create-wrapper echo of a streamed call.
 * Rule 2: a row whose request hash and four token counts equal the row just before it is the create-wrapper copy
 *         of a parse call (the two are recorded back to back, ~1 ms apart).
 * Checked (tests): every echo has a real call with the same request hash, and the real calls add up to the ledger.
 */
export function dedupe(calls: SealedCall[]) {
  const unique: SealedCall[] = [];
  const echoes: Echo[] = [];
  let prev: SealedCall | null = null;
  for (const c of calls) {
    if (c.ok && tokens(c) === 0) echoes.push({ row: c, kind: "stream-create echo (no usage)" });
    else if (
      prev &&
      prev.requestHash === c.requestHash &&
      prev.input === c.input &&
      prev.output === c.output &&
      prev.cacheRead === c.cacheRead &&
      prev.cacheWrite === c.cacheWrite
    )
      echoes.push({ row: c, kind: "parse-create duplicate (same usage)" });
    else unique.push(c);
    prev = c;
  }
  return { unique, echoes };
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : NaN);
export const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
export function quantile(xs: number[], q: number) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
}

/** The pilot's cases by role (ids of the sealed pilot: read here, never reused as new test cases). */
export const ROLE_OF_CASE: Record<string, string> = {
  "he-fd-missing": "frontdesk",
  "he-fd-hesitate": "frontdesk",
  "he-fd-angry": "frontdesk",
  "he-fd-discount": "frontdesk",
  "he-ceo-crossdept": "ceo",
  "he-collections-routine": "collections",
  "he-cmo-initiative": "cmo",
};

/** A call made with another tool set inside the same case and arm is a delegate's call (in the pilot: social, for cmo). */
export function attribute(unique: SealedCall[]) {
  const firstTools = new Map<string, string>();
  return unique
    .filter((c) => c.phase === "agent")
    .map((c) => {
      const k = `${c.case}|${c.arm}`;
      const sig = c.toolNames.join(",");
      if (!firstTools.has(k)) firstTools.set(k, sig);
      const lead = ROLE_OF_CASE[c.case] ?? "?";
      const role = sig === firstTools.get(k) ? lead : lead === "cmo" ? "social (delegate)" : `${lead} delegate`;
      return { ...c, role, cold: c.cacheRead === 0 && c.cacheWrite > 0 };
    });
}

export function reconcile(s: Sealed = loadSealed()) {
  const { unique, echoes } = dedupe(s.calls);
  const agent = unique.filter((c) => c.phase === "agent");
  const judge = unique.filter((c) => c.phase === "judge");
  const shownUsd = sum(s.calls.map((c) => c.usd));
  const agentUsd = sum(agent.map((c) => c.usd));
  const judgeUsd = sum(judge.map((c) => c.usd));
  const stream = echoes.filter((e) => e.kind.startsWith("stream"));
  return {
    rows: s.calls.length,
    uniqueCalls: unique.length,
    agentCalls: agent.length,
    judgeCalls: judge.length,
    echoes: {
      streamCreate: stream.length,
      streamCreatePhases: [...new Set(stream.map((e) => e.row.phase))],
      parseCreate: echoes.length - stream.length,
      parseCreatePhases: [...new Set(echoes.filter((e) => !e.kind.startsWith("stream")).map((e) => e.row.phase))],
      usd: sum(echoes.map((e) => e.row.usd)),
      everyEchoHasItsCall: echoes.every((e) => unique.some((u) => u.requestHash === e.row.requestHash)),
      streamEchoLatencyMedianMs: quantile(stream.map((e) => e.row.latencyMs), 0.5),
    },
    shownUsd,
    agentUsd,
    judgeUsd,
    realUsd: agentUsd + judgeUsd,
    ledgerUsd: s.ledger.totalUsd,
    excessUsd: shownUsd - (agentUsd + judgeUsd),
    byArm: Object.fromEntries(
      ["A", "B"].map((a) => [a, { calls: agent.filter((c) => c.arm === a).length, usd: sum(agent.filter((c) => c.arm === a).map((c) => c.usd)) }])
    ),
  };
}

/** Per role and arm: replies, calls, cost per reply, cold first call, loop calls, output and latency (all measured). */
export function perRole(s: Sealed = loadSealed()) {
  const calls = attribute(dedupe(s.calls).unique);
  const out = [];
  for (const arm of ["A", "B"]) {
    for (const lead of ["frontdesk", "ceo", "collections", "cmo"]) {
      const cases = Object.keys(ROLE_OF_CASE).filter((k) => ROLE_OF_CASE[k] === lead);
      const cs = calls.filter((c) => cases.includes(c.case) && c.arm === arm);
      const own = cs.filter((c) => c.role === lead);
      const firsts = own.filter((c) => c.cold);
      const loops = own.filter((c) => !c.cold);
      const turns = s.turns.filter((t) => cases.includes(t.case) && t.arm === arm);
      out.push({
        arm,
        role: lead,
        replies: cases.length,
        calls: cs.length,
        delegateCalls: cs.length - own.length,
        usd: sum(cs.map((c) => c.usd)),
        usdPerReply: sum(cs.map((c) => c.usd)) / cases.length,
        firstCallUsdMean: mean(firsts.map((c) => c.usd)),
        firstCallPromptTokensMean: mean(firsts.map((c) => c.input + c.cacheWrite)),
        firstCallOutputMean: mean(firsts.map((c) => c.output)),
        loopCalls: loops.length,
        loopCallUsdMean: mean(loops.map((c) => c.usd)),
        loopCallWriteMean: mean(loops.map((c) => c.cacheWrite)),
        loopCallOutputMean: mean(loops.map((c) => c.output)),
        delegateUsd: sum(cs.filter((c) => c.role !== lead).map((c) => c.usd)),
        wallMsPerReply: mean(turns.map((t) => t.wallMs)),
        callLatencyMedianMs: quantile(cs.map((c) => c.latencyMs), 0.5),
        callLatencyMaxMs: Math.max(...cs.map((c) => c.latencyMs)),
      });
    }
  }
  return out;
}

/** What the pilot says about the prompt cache (measured). */
export function cacheFacts(s: Sealed = loadSealed()) {
  const calls = attribute(dedupe(s.calls).unique);
  const first = calls.filter((c) => c.cold);
  const loop = calls.filter((c) => !c.cold);
  // first calls of different conversations with the same system text and tools: was the prefix reused?
  const seen = new Map<string, (typeof calls)[number]>();
  const pairs: { first: string; second: string; secondCacheRead: number; secondCacheWrite: number }[] = [];
  for (const c of [...first].sort((x, y) => x.seq - y.seq)) {
    const k = `${c.systemHash}|${c.toolNames.join(",")}`;
    const p = seen.get(k);
    if (p && p.case !== c.case) pairs.push({ first: `${p.case}/${p.arm}`, second: `${c.case}/${c.arm}`, secondCacheRead: c.cacheRead, secondCacheWrite: c.cacheWrite });
    else if (!p) seen.set(k, c);
  }
  return {
    firstCalls: first.length,
    firstCallsWithCacheRead: first.filter((c) => c.cacheRead > 0).length,
    firstCallUsdMean: mean(first.map((c) => c.usd)),
    loopCalls: loop.length,
    loopReadShare: sum(loop.map((c) => c.cacheRead)) / sum(loop.map((c) => c.cacheRead + c.cacheWrite + c.input)),
    loopCallUsdMean: mean(loop.map((c) => c.usd)),
    crossConversationPairs: pairs,
  };
}

/** The pilot's own forecast against what it measured: how far the planning formula was off. */
export function forecastCalibration(s: Sealed = loadSealed()) {
  const r = reconcile(s);
  const planAgent = sum(s.plan.perCase.map((p) => sum(p.armsUsd)));
  const planJudge = sum(s.plan.perCase.map((p) => p.judgeUsd));
  return {
    planAgentUsd: planAgent,
    measuredAgentUsd: r.agentUsd,
    agentRatio: r.agentUsd / planAgent,
    planJudgeUsd: planJudge,
    measuredJudgeUsd: r.judgeUsd,
    judgeRatio: r.judgeUsd / planJudge,
    planTotalUsd: s.plan.expectedUsd,
    capUsd: s.plan.capUsd,
  };
}

/** Judge calls (measured): input, output, dollars per call. */
export function judgeFacts(s: Sealed = loadSealed()) {
  const j = dedupe(s.calls).unique.filter((c) => c.phase === "judge");
  return {
    n: j.length,
    usdMean: mean(j.map((c) => c.usd)),
    usdMax: Math.max(...j.map((c) => c.usd)),
    inputMean: mean(j.map((c) => c.input)),
    outputMean: mean(j.map((c) => c.output)),
    latencyMedianMs: quantile(j.map((c) => c.latencyMs), 0.5),
  };
}
