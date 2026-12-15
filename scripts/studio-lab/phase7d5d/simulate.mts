/**
 * 7D.5-D part 7: the three acceptance jobs (01 פריים חוזר, 02 חרסית, 03 Scorza), before and after the option-D
 * changes, as plain token arithmetic. No model, no key, no money. Every number carries its source:
 *   measured  - read from a run's ledger (7D.5 run 01; 7D.4 runs 01/02/03)
 *   derived   - computed from measured money (7D.4 ledgers keep cost and output, not the cache split: the split is
 *               solved assuming each call re-read the previous prefix from the cache)
 *   estimate  - an assumption, stated next to it
 * Prices: Opus 5.5 ($4 in, $20 out, $0.20 cache read, $5 cache write per 1M tokens).
 * The required cap repeats the product's reservation rule: money already spent + this call's worst case (its
 * whole context at the cache-write price + its full output allowance, OUTPUT_CAPS) + what is kept ahead (aheadUsd).
 *   tsx scripts/studio-lab/phase7d5d/simulate.mts [out.json]
 */
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "simulation-not-a-key";
const { OUTPUT_CAPS, aheadUsd } = await import("../../../server/modules/economy/outputBudget");
type Task = keyof typeof OUTPUT_CAPS;
const P = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
const outFile = path.resolve(process.argv[2] ?? "docs/agents-audit/7d5/D/simulation.json");
const here = path.dirname(new URL(import.meta.url).pathname);
const TIERS = JSON.parse(fs.readFileSync(path.join(here, "tiers.json"), "utf8"));

type Src = "measured" | "derived" | "estimate";
/** One designer call: what it wrote, what it adds to the conversation (the next call's cache write). */
type Call = { what: string; task: Task; out: number; add: number; src: Src; note?: string };
/** A fresh call outside the conversation (the critic's pair, the concept team). */
type Fresh = { what: string; in: number; out: number; src: Src; note?: string };
/** A restart: the conversation is rebuilt from system + this stage's tools + request + job card. */
type Restart = { restart: string; prefix: number; write: number; src: Src; note: string };
type Step = Call | Fresh | Restart;

// ---- measured sizes (sources in the report) ----
/** 7D.5 run 01: the first call wrote 19,952 tokens (system 5,182 chars + 34 tools 32,107 chars + request + photo). */
const FIRST_7D5 = 19952;
/** chars per token, measured on that first call (≈2.05). */
const CPT = (5182 + 32107) / (FIRST_7D5 - 1764);
const SYSTEM = Math.round(5182 / CPT);
const TOOLS = { all: FIRST_7D5 - 1764 - Math.round(5182 / CPT) };
const REQUEST = 1764; // request text + the photo (19,952 - system - tools)
/** The critic's pair as measured in 7D.4 (01): input 2,654 / 4,540, output 1,338 / 1,763. */
const CRITIC: Fresh[] = [
  { what: "critic: technical+look", in: 2654, out: 1338, src: "measured" },
  { what: "critic: blind art", in: 4540, out: 1763, src: "measured" },
];
/** One picture repeated in a tool result costs about this many tokens (photo 5652x3320 sent at 1568 px). */
const PHOTO = 1118;

/** 7D.4 ledgers: cost and output per call; the cache split derived (see header). */
function derive(file: string) {
  const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const out: { kind: string; usd: number; in: number; out: number; write?: number; read?: number }[] = [];
  let read = 0;
  for (const r of rows) {
    if (r.kind === "create") {
      out.push({ kind: "critic", usd: r.usd, in: r.in, out: r.out });
      continue;
    }
    const write = Math.max(0, Math.round((r.usd - r.out * 20e-6 - r.in * 4e-6 - read * 0.2e-6) / 5e-6));
    out.push({ kind: "stream", usd: r.usd, in: r.in, out: r.out, write, read });
    read += write;
  }
  return out;
}
const D4 = Object.fromEntries(["01", "02", "03"].map((b) => [b, derive(`docs/agents-audit/7d4/accept/run/${b}/ledger.jsonl`)]));
const writes = (b: string) => D4[b].filter((r) => r.kind === "stream").map((r) => r.write!);
const outs = (b: string) => D4[b].filter((r) => r.kind === "stream").map((r) => r.out);

/** The tail the 7D.5 run never reached (and 7D.4-02 never reached): technical fix, one critique, one art fix, finish. */
const TAIL: Step[] = [
  { what: "technical fix (render again)", task: "fix", out: 1500, add: 5200, src: "estimate", note: "a whole compose again, as the system then did" },
  { what: "critique_design", task: "fix", out: 560, add: 3000, src: "estimate", note: "559 chars input measured in 7D.5-01" },
  ...CRITIC,
  { what: "art fix (revise_layers)", task: "fix", out: 722, add: 5200, src: "estimate", note: "output as 7D.4-01 measured" },
  { what: "finish_ad_job", task: "fix", out: 346, add: 1200, src: "estimate", note: "output as 7D.4-01 measured" },
  { what: "answer to the owner", task: "final", out: 1029, add: 0, src: "estimate", note: "output as 7D.4-01 measured" },
];

// ---- BEFORE: as the system ran ----
const w2 = writes("02"), o2 = outs("02"), w3 = writes("03"), o3 = outs("03");
const BEFORE: Record<string, { first: number; firstSrc: Src; steps: Step[]; note: string }> = {
  "01 פריים חוזר": {
    first: FIRST_7D5,
    firstSrc: "measured",
    note: "7D.5 run 01: calls 1-9 measured with the real cache split (the run stopped at call 9); the rest is the estimated tail",
    steps: [
      { what: "start_ad_job + use_photo + brand + search", task: "planning", out: 942, add: 2850, src: "measured" },
      { what: "assess_photo", task: "planning", out: 1127, add: 2205, src: "measured" },
      { what: "propose_directions (refused: 2 fields under 12 chars)", task: "planning", out: 1827, add: 7800, src: "measured" },
      { what: "propose_directions (whole rewrite)", task: "planning", out: 1905, add: 8106, src: "measured" },
      { what: "choose_direction + choose_method", task: "choosing", out: 577, add: 711, src: "measured" },
      { what: "cut_out", task: "creative", out: 288, add: 1149, src: "measured" },
      { what: "compose_layers (refused: valign center, gradient at [x,y])", task: "creative", out: 2371, add: 4523, src: "measured" },
      { what: "compose_layers (whole rewrite, rendered)", task: "creative", out: 3554, add: 5208, src: "measured" },
      { what: "critique_design (refused by the measured check)", task: "fix", out: 804, add: 1000, src: "measured", note: "output measured; what it added is an estimate (the run stopped)" },
      ...TAIL,
    ],
  },
  "02 חרסית": {
    first: D4["02"][0].write!,
    firstSrc: "derived",
    note: "7D.4 run 02: 8 calls measured (output, cost), cache split derived; stopped by the spend guard; then the estimated tail",
    steps: [
      ...o2.map((o, i) => ({ what: `7D.4-02 call ${i + 1}`, task: (i < 3 ? "planning" : i < 4 ? "choosing" : "creative") as Task, out: o, add: w2[i + 1] ?? 5200, src: (w2[i + 1] ? "derived" : "estimate") as Src })),
      ...TAIL,
    ],
  },
  "03 Scorza": {
    first: D4["03"][0].write!,
    firstSrc: "derived",
    note: "7D.4 run 03: the whole job measured (16 calls: 14 designer + the critic's pair), cache split derived",
    steps: [
      ...o3.slice(0, 10).map((o, i) => ({ what: `7D.4-03 call ${i + 1}`, task: (i < 3 ? "planning" : i < 4 ? "choosing" : i < 7 ? "creative" : "fix") as Task, out: o, add: w3[i + 1], src: "derived" as Src })),
      ...D4["03"].filter((r) => r.kind === "critic").map((r, i) => ({ what: `critic call ${i + 1}`, in: r.in, out: r.out, src: "measured" as Src })),
      ...o3.slice(10).map((o, i) => ({ what: `7D.4-03 call ${i + 11}`, task: (i === o3.length - 11 ? "final" : "fix") as Task, out: o, add: w3[i + 11] ?? 0, src: "derived" as Src })),
    ],
  },
};

// ---- AFTER: the same job with the option-D changes, per tier ----
/** Per business: the accepted compose (its measured output) and the first write. */
const BIZ: Record<string, { first: number; firstSrc: Src; compose: number; composeSrc: string }> = {
  "01 פריים חוזר": { first: FIRST_7D5, firstSrc: "measured", compose: 2371, composeSrc: "7D.5-01 call 7 (accepted after the aliases)" },
  "02 חרסית": { first: D4["02"][0].write!, firstSrc: "derived", compose: o2[6], composeSrc: "7D.4-02 call 7" },
  "03 Scorza": { first: D4["03"][0].write!, firstSrc: "derived", compose: o3[5], composeSrc: "7D.4-03 call 6" },
};
function after(name: string, tier: { team: boolean; stages: boolean; critiques: number; artFixes: number }) {
  const b = BIZ[name];
  const card = { make: 2000, fix: 2500 };
  const s: Step[] = [
    { what: "start_ad_job + use_photo + brand + search", task: "planning", out: 942, add: 2850 - PHOTO, src: "estimate", note: "7D.5-01 measured, minus the photo sent again by use_photo (same bytes: not sent twice)" },
    tier.team
      ? { what: "assess_photo + ask_concept_team", task: "planning", out: 1127 + 150, add: 2205 - PHOTO + 300 + 1900, src: "estimate", note: "assess as measured; the photo not sent again; the team's three concepts come back as ~1,900 tokens" }
      : { what: "assess_photo", task: "planning", out: 1127, add: 2205 - PHOTO, src: "estimate", note: "as measured, the photo not sent again" },
    ...(tier.team
      ? [{ what: "concept team (Alon + Adi, one call)", in: 4500, out: 2500, src: "estimate" as Src, note: "one structured call, effort medium, cap 6,000" }]
      : [{ what: "propose_directions (accepted; a short field would be fixed by fix_of, not rewritten)", task: "planning" as Task, out: 1905, add: 8106, src: "measured" as Src, note: "7D.5-01 call 4" }]),
    { what: tier.team ? "choose_direction (Tamar judges the team's concepts) + choose_method" : "choose_direction + choose_method", task: "choosing", out: 577 + (tier.team ? 200 : 0), add: 711, src: tier.team ? "estimate" : "measured" },
    ...(tier.stages ? [{ restart: "make", prefix: SYSTEM + TOOLS.all + REQUEST + card.make, write: REQUEST + card.make, src: "estimate" as Src, note: `tools ${TOOLS.all} + system ${SYSTEM} read from the cache (unchanged); request/photo ${REQUEST} + job card ~${card.make} written` }] : []),
    { what: "cut_out", task: "creative", out: 288, add: 1149, src: "measured" },
    { what: "compose_layers (accepted: valign/gradient aliases are read, not refused)", task: "creative", out: b.compose, add: 5208, src: "measured", note: `output: ${b.composeSrc}` },
    { what: "technical fix (revise_layers patch)", task: "fix", out: 400, add: 5200, src: "estimate", note: "a patch of the refused findings, not a whole compose" },
  ];
  for (let c = 0; c < tier.critiques; c++) {
    s.push({ what: "critique_design", task: "fix", out: 560, add: 3000, src: "estimate" }, ...CRITIC);
    if (c === 0 && tier.stages) s.push({ restart: "fix", prefix: SYSTEM + TOOLS.all + REQUEST + card.fix, write: REQUEST + card.fix, src: "estimate", note: `tools + system read from the cache; request/photo ${REQUEST} + job card with the critique ~${card.fix} written` });
    if (c < tier.artFixes) s.push({ what: "art fix (revise_layers)", task: "fix", out: 722, add: 5200, src: "estimate" });
  }
  s.push({ what: "finish_ad_job", task: "fix", out: 346, add: 1200, src: "estimate" }, { what: "answer to the owner", task: "final", out: 1029, add: 0, src: "estimate" });
  return { first: b.first, firstSrc: b.firstSrc, steps: s };
}

// ---- the arithmetic ----
const isFresh = (x: Step): x is Fresh => "in" in x;
const isRestart = (x: Step): x is Restart => "restart" in x;
function run(first: number, steps: Step[], critiques: number) {
  let ctx = first, write = first, spent = 0, spentNoCache = 0, need = 0, needToFinish = 0, maxCtx = first, calls = 0, judged = 0;
  const rows: Record<string, unknown>[] = [];
  for (const st of steps) {
    if (isRestart(st)) {
      ctx = st.prefix;
      write = st.write;
      rows.push({ restart: st.restart, prefix: st.prefix, src: st.src, note: st.note });
      continue;
    }
    calls++;
    if (isFresh(st)) {
      const usd = (st.in * P.input + st.out * P.output) / 1e6;
      need = Math.max(need, spent + (st.in * P.cacheWrite + OUTPUT_CAPS.critique * P.output) / 1e6);
      needToFinish = Math.max(needToFinish, spent + (st.in * P.cacheWrite + Math.max(st.out, 1500) * P.output) / 1e6);
      spent += usd;
      spentNoCache += usd;
      if (st.what.startsWith("critic: blind")) judged++;
      rows.push({ what: st.what, fresh: true, in: st.in, out: st.out, usd: +usd.toFixed(4), src: st.src, note: st.note });
      continue;
    }
    const read = ctx - write;
    const usd = (read * P.cacheRead + write * P.cacheWrite + st.out * P.output) / 1e6;
    const noCache = (ctx * P.input + st.out * P.output) / 1e6;
    const keep: ("critique" | "final")[] = st.task === "final" ? [] : judged < critiques ? ["critique", "final"] : ["final"];
    const ahead = st.task === "critique" || st.task === "final" ? 0 : aheadUsd({ keep, conversationTokens: ctx, model: P, critic: P }).total;
    const worst = (ctx * P.cacheWrite + OUTPUT_CAPS[st.task] * P.output) / 1e6;
    const fits = (ctx * P.cacheWrite + Math.max(st.out, 1500) * P.output) / 1e6;
    need = Math.max(need, spent + worst + ahead);
    needToFinish = Math.max(needToFinish, spent + fits + ahead);
    rows.push({ what: st.what, task: st.task, context: ctx, cacheRead: read, cacheWrite: write, out: st.out, usd: +usd.toFixed(4), noCacheUsd: +noCache.toFixed(4), worstUsd: +worst.toFixed(4), aheadUsd: +ahead.toFixed(4), src: st.src, note: st.note });
    spent += usd;
    spentNoCache += noCache;
    maxCtx = Math.max(maxCtx, ctx);
    ctx += st.add;
    write = st.add;
  }
  return { calls, maxContext: maxCtx, usd: +spent.toFixed(4), noCacheUsd: +spentNoCache.toFixed(4), requiredCapUsd: +need.toFixed(4), capToFinishUsd: +needToFinish.toFixed(4), rows };
}

const out: Record<string, unknown> = { prices: P, charsPerToken: +CPT.toFixed(2), sizes: { SYSTEM, TOOLS, REQUEST, PHOTO }, tiers: TIERS, before: {}, after: {} };
for (const [name, j] of Object.entries(BEFORE)) (out.before as Record<string, unknown>)[name] = { note: j.note, firstWrite: j.first, firstSrc: j.firstSrc, conceptTeam: "not called (Tamar wrote the concepts herself)", ...run(j.first, j.steps, 1) };
for (const [tierName, t] of Object.entries(TIERS as Record<string, { team: boolean; stages: boolean; critiques: number; artFixes: number; agentLoop: boolean }>)) {
  const per: Record<string, unknown> = {};
  for (const name of Object.keys(BIZ)) {
    const a = after(name, t);
    per[name] = { firstWrite: a.first, firstSrc: a.firstSrc, conceptTeam: t.team ? "called once (Alon + Adi in one call); Tamar judges, may reject once" : "not called", ...run(a.first, a.steps, t.critiques) };
  }
  (out.after as Record<string, unknown>)[tierName] = per;
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
const line = (label: string, r: { calls: number; maxContext: number; usd: number; noCacheUsd: number; requiredCapUsd: number; capToFinishUsd: number }) => console.log(`${label.padEnd(34)} calls ${String(r.calls).padStart(2)}  maxCtx ${String(r.maxContext).padStart(6)}  cached $${r.usd.toFixed(3)}  no-cache $${r.noCacheUsd.toFixed(3)}  cap $${r.requiredCapUsd.toFixed(3)}  finish-cap $${r.capToFinishUsd.toFixed(3)}`);
for (const [n, r] of Object.entries(out.before as Record<string, never>)) line(`before ${n}`, r);
for (const [t, per] of Object.entries(out.after as Record<string, Record<string, never>>)) for (const [n, r] of Object.entries(per)) line(`${t} ${n}`, r);

// The staging restarts' trade-off: the same tiers without them (cheaper with a warm cache, dearer without one and in the cap).
const noStages: Record<string, unknown> = {};
for (const [tierName, t] of Object.entries(TIERS as Record<string, { team: boolean; stages: boolean; critiques: number; artFixes: number }>)) {
  const per: Record<string, unknown> = {};
  for (const name of Object.keys(BIZ)) {
    const a = after(name, { ...t, stages: false });
    const r = run(a.first, a.steps, t.critiques);
    per[name] = { calls: r.calls, maxContext: r.maxContext, usd: r.usd, noCacheUsd: r.noCacheUsd, requiredCapUsd: r.requiredCapUsd, capToFinishUsd: r.capToFinishUsd };
    line(`${tierName} (no restarts) ${name}`, r);
  }
  noStages[tierName] = per;
}
out.afterWithoutRestarts = noStages;
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
