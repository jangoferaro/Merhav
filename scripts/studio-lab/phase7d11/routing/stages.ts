/**
 * 7D.11 part 6: the staged routing experiment: what each stage asks, of whom, on which recorded inputs, how it is
 * scored, who goes on, and what it costs. Cheapest and most telling first; a stage runs only for the candidates
 * the stage before kept. Every candidate gets the same inputs (the product's own prompts, via router.ts).
 *
 * Token sizes per call: scripted8.ts SIZE (measured in run 02 and 7D.4, or calculated), and for a comparison
 * critique the judge reads one more picture and the goals and measurements (+2,400 in) and writes the comparison
 * (+650 out). Worst case: every call 1.5x its size.
 */
import { CANDIDATES, byId } from "./router";

export const SIZE = {
  plan: { in: 3630, out: 2200 },
  concepts: { in: 4190, out: 5043 },
  produce: { in: 8700, out: 6061 },
  fix: { in: 7000, out: 1500 },
  blind: { in: 2654, out: 1338 },
  judge: { in: 4540, out: 1853 },
  compare: { in: 6940, out: 2500 },
} as const;
type Call = keyof typeof SIZE;

export type Stage = { id: string; what: string; tasks: string; inputs: string; candidates: string[]; perCandidate: Partial<Record<Call, number>>; scoring: string[]; goesOn: string };

export const STAGES: Stage[] = [
  {
    id: "S1",
    what: "visual critique and comparison of versions (the critic's two calls)",
    tasks: "blind description + professional critique of 3 recorded renders; comparison of 2 pairs whose better version the owner already judged, each in both orders",
    inputs: "Harsit: original (7D.9 lab), fix as delivered (7D.9 lab), fix on the 7D.10 engine; the recorded brief, rationale, fix goals and code measurements; the owner's scores 6.8 / 6.4 / 7.2",
    candidates: ["opus", "sonnet", "haiku", "luna", "sol", "mini"],
    perCandidate: { blind: 7, judge: 3, compare: 4 },
    scoring: [
      "code: picks the version the owner preferred, in both orders (position bias shows as a flip)",
      "code: names the defects code measured (grain boxes and the hard band edge in the delivered fix; the brand crowding the call to action in the 7D.10 fix)",
      "code: valid answer, every dimension with evidence, Hebrew read correctly (the words it quotes exist on the ad)",
      "owner, blind (free): the three critiques of one ad side by side, models hidden",
    ],
    goesOn: "both pairs right in both orders, at least half the measured defects named, no misread Hebrew; Opus goes on as the baseline",
  },
  {
    id: "S2",
    what: "concepts and copy (Alon and Adi's call), Hebrew and Italian",
    tasks: "three concepts with their words for each of 3 businesses",
    inputs: "the 3 test businesses of 7D.4 (two Hebrew, one Italian): photo, brief and verified facts, a fixed brief written by code from them (the same for every candidate)",
    candidates: ["opus", "sonnet", "haiku", "luna", "sol", "mini"],
    perCandidate: { concepts: 3 },
    scoring: [
      "code: the product's own checks (a concept that restates the brief, a fact or a price not in the business details, a reference not given, the language)",
      "owner, blind (free): per business, the candidates' concept sets side by side, models hidden: which would you hand to a designer",
    ],
    goesOn: "no invented fact, language right, owner's blind choice in the top half for at least 2 of 3 businesses",
  },
  {
    id: "S3",
    what: "photo reading, layer document and fix (the designer's calls), judged by Opus",
    tasks: "the whole reduced path on each business: plan (photo reading) and produce (layer document) and fix by the candidate; the critic stays Opus",
    inputs: "the same 3 businesses; the engine and its measured checks as they are",
    candidates: ["opus", "best maker of S2", "second maker of S2"],
    perCandidate: { plan: 3, concepts: 3, produce: 3, fix: 3, blind: 6, judge: 3, compare: 3 },
    scoring: [
      "code: renders at first try, blocking findings, measured fix as asked, invented facts",
      "Opus critic: verdict and comparison (the same critic for all)",
      "owner, blind (free): the finished ads side by side in a phone feed, models hidden",
    ],
    goesOn: "a cheaper maker that the owner ranks level with Opus on at least 2 of 3 ads is a candidate route for the product (still behind a flag)",
  },
];

const usd = (c: string, call: Call, n: number, k = 1) => {
  const m = byId(c);
  return (n * k * (SIZE[call].in * m.inUsd + SIZE[call].out * m.outUsd)) / 1e6;
};
/** Expected and worst cost of a stage for the candidates given (S3 makers named; its critic calls are Opus). */
export function stageCost(st: Stage, candidates = st.candidates, only: Partial<Record<string, Partial<Record<Call, number>>>> = {}) {
  const rows = candidates.map((c) => {
    let exp = 0;
    for (const [call, n] of Object.entries(only[c] ?? st.perCandidate) as [Call, number][]) {
      const who = st.id === "S3" && (call === "blind" || call === "judge" || call === "compare") ? "opus" : c;
      exp += usd(who, call, n);
    }
    return { candidate: c, expected: Math.round(exp * 1e4) / 1e4, worst: Math.round(exp * 1.5 * 1e4) / 1e4 };
  });
  return { stage: st.id, rows, expected: Math.round(rows.reduce((s, r) => s + r.expected, 0) * 1e4) / 1e4, worst: Math.round(rows.reduce((s, r) => s + r.worst, 0) * 1e4) / 1e4 };
}
export const candidateIds = CANDIDATES.map((c) => c.id);

/**
 * The smallest run that can still conclude: Opus reuses its one 7D.9 critique (the original; the fix was not critiqued then) so
 * it is asked only for the two other renders and the comparisons; GPT-6 Sol is left out at first (Sonnet's price: it joins
 * only if Luna shows that OpenAI's line is worth a second look). S3 is priced for Opus and the best two makers.
 */
export const MINIMAL = {
  S1: { candidates: ["opus", "sonnet", "haiku", "luna", "mini"], only: { opus: { blind: 6, judge: 2, compare: 4 } } },
  S2: { candidates: ["opus", "sonnet", "haiku", "luna", "mini"], only: {} },
  S3: { candidates: ["opus", "sonnet", "luna"], only: {} },
};
export function minimalPlan() {
  const [s1, s2, s3] = STAGES;
  const a = stageCost(s1, MINIMAL.S1.candidates, MINIMAL.S1.only);
  const b = stageCost(s2, MINIMAL.S2.candidates, MINIMAL.S2.only);
  const c = stageCost(s3, MINIMAL.S3.candidates, MINIMAL.S3.only);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { S1: a, S2: b, S3: c, firstStep: { expected: r(a.expected + b.expected), worst: r(a.worst + b.worst), capUsd: Math.ceil((a.worst + b.worst) * 10) / 10 }, withS3: { expected: r(a.expected + b.expected + c.expected), worst: r(a.worst + b.worst + c.worst) } };
}
