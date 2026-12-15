/**
 * 7D.12: expected / worst cost and hard cap of the routing stages, with the corrected prices (prices.ts).
 * Sizes per call: phase7d11 stages.ts SIZE (measured in run 02 and 7D.4, or calculated). Expected = those sizes,
 * no cache (caching only lowers it). Worst = every call 1.5x its size. Hard cap = worst + the largest single call's
 * pre-check worst (the router refuses a call whose whole output allowance could pass the cap, so the cap needs
 * that headroom or the last calls of an honest run are refused).
 */
import { SIZE } from "../../phase7d11/routing/stages";
import { usdOf } from "./prices";

type Call = keyof typeof SIZE;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const cost = (who: string, call: Call, n: number) => n * usdOf(who, { input_tokens: SIZE[call].in, output_tokens: SIZE[call].out });

/** The largest single call's pre-check worst seen in the S3 dry run: Opus produce, $0.27 (input as cache write + its whole 12,000-token allowance). */
export const MAX_CALL_WORST = 0.3;

/** S3: per business and maker: plan, concepts, produce by the maker, F fixes by the maker; critic (Opus) blind 1+F, judge 1, compare F. */
export function s3Plan(makers: string[], businesses = 3, fixes = 1, critic = "opus") {
  const rows = makers.map((m) => {
    const making = cost(m, "plan", 1) + cost(m, "concepts", 1) + cost(m, "produce", 1) + cost(m, "fix", fixes);
    const judging = cost(critic, "blind", 1 + fixes) + cost(critic, "judge", 1) + cost(critic, "compare", fixes);
    const exp = businesses * (making + judging);
    return { maker: m, perAd: r4(making + judging), making: r4(making), judging: r4(judging), expected: r4(exp), worst: r4(exp * 1.5) };
  });
  const expected = r4(rows.reduce((s, r) => s + r.expected, 0));
  const worst = r4(rows.reduce((s, r) => s + r.worst, 0));
  return { stage: "S3", makers, businesses, fixes, critic, rows, expected, worst, capUsd: Math.ceil((worst + MAX_CALL_WORST) * 10) / 10 };
}

/** S1 and S2 as 7D.11 defined them (stages.ts STAGES and MINIMAL), priced with the corrected prices. */
import { STAGES, MINIMAL } from "../../phase7d11/routing/stages";
export function studioStage(id: "S1" | "S2", candidates?: string[]) {
  const st = STAGES.find((s) => s.id === id)!;
  const m = MINIMAL[id] as { candidates: string[]; only: Record<string, Partial<Record<Call, number>>> };
  const rows = (candidates ?? m.candidates).map((c) => {
    const exp = Object.entries(m.only[c] ?? st.perCandidate).reduce((s, [call, n]) => s + cost(c, call as Call, n as number), 0);
    return { candidate: c, expected: r4(exp), worst: r4(exp * 1.5) };
  });
  const expected = r4(rows.reduce((s, r) => s + r.expected, 0));
  const worst = r4(rows.reduce((s, r) => s + r.worst, 0));
  return { stage: id, rows, expected, worst };
}

/**
 * Agent turns outside the studio (stage B). Sizes: the first call's input measured by run-tasks.mts on the product's own
 * request (Hebrew 4,300-11,300 characters = 1,700-4,500 tokens at 2.5 chars/token); a turn is taken as 3 calls with the
 * history growing (15,000 input tokens in all, no cache counted) and 1,500 output tokens (thinking included): calculated,
 * not measured. The judge: one blind pairwise call by Opus per scenario (both answers, the scenario, its expected
 * behaviour: 6,000 in / 1,000 out, calculated).
 */
export const TURN = { in: 15_000, out: 1_500 };
export const PAIR_JUDGE = { in: 6_000, out: 1_000 };
export function agentStage(id: string, scenarios: number, candidates: string[], judged: number) {
  const turn = (c: string) => usdOf(c, { input_tokens: TURN.in, output_tokens: TURN.out });
  const rows = candidates.map((c) => ({ candidate: c, perTurn: r4(turn(c)), expected: r4(scenarios * turn(c)) }));
  const judge = r4(judged * usdOf("opus", { input_tokens: PAIR_JUDGE.in, output_tokens: PAIR_JUDGE.out }));
  const expected = r4(rows.reduce((s, r) => s + r.expected, 0) + judge);
  return { stage: id, scenarios, rows, judge, expected, worst: r4(expected * 1.5), capUsd: Math.ceil((expected * 1.5 + 0.2) * 10) / 10 };
}
