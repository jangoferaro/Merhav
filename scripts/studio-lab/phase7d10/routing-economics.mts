/**
 * 7D.10 part 8: the cost of one ad by routing, from the real 7D.9 tokens. No model call.
 *   npx tsx scripts/studio-lab/phase7d10/routing-economics.mts <out.json>
 *
 * Tokens per call (input / output):
 *   measured in 7D.9 (lab, real):  blind 3,376/1,821 · judge 10,558/4,411 · fix 6,633/5,352
 *   measured in run 02 (7D.4-6):   concepts 4,190/5,043 · produce 8,700/6,061 (output measured, input calculated)
 *   calculated:                    plan 3,630/2,200 · comparison judge = judge + one picture (1,600) + goals and
 *                                  measurements (1,000) in, + 600 out
 * The same token counts are used for every model: OpenAI models count tokens differently (an estimate, said).
 * Fix rate and rejection rate are separate assumptions; a rejected attempt is made again in full.
 */
import fs from "node:fs";

const PRICE: Record<string, { in: number; out: number; note: string }> = {
  "opus-5.5": { in: 4, out: 20, note: "Anthropic list price" },
  "sonnet-5.5": { in: 2, out: 10, note: "Anthropic list price" },
  "haiku-5.5": { in: 0.1, out: 0.5, note: "Anthropic list price (prompts up to 100K)" },
  "gpt-6-luna": { in: 0.1, out: 0.5, note: "OpenAI list price (7D.8 PRICES.md)" },
  "gpt-5.4-mini": { in: 0.75, out: 4.5, note: "OpenAI list price (7D.8 PRICES.md)" },
  "gpt-5.4": { in: 2.5, out: 15, note: "OpenAI list price (7D.8 PRICES.md)" },
};
const TOK = {
  plan: { in: 3630, out: 2200, basis: "calculated" },
  concepts: { in: 4190, out: 5043, basis: "measured run 02" },
  produce: { in: 8700, out: 6061, basis: "output measured run 02" },
  blind: { in: 3376, out: 1821, basis: "measured 7D.9" },
  judge: { in: 10558, out: 4411, basis: "measured 7D.9" },
  fix: { in: 6633, out: 5352, basis: "measured 7D.9" },
  compare: { in: 13158, out: 5011, basis: "calculated from the 7D.9 judge" },
} as const;
type Step = keyof typeof TOK;
const usd = (s: Step, m: string) => (TOK[s].in * PRICE[m].in + TOK[s].out * PRICE[m].out) / 1e6;

/** Which model does which step. "Premium" decisions: the idea's choice, the professional critique, the comparison. */
const ARCH: Record<string, { why: string; route: Record<Step, string>; status: string }> = {
  A_all_opus: { why: "today: every call on the main model", status: "measured in 7D.9 (the critic and fix calls)", route: { plan: "opus-5.5", concepts: "opus-5.5", produce: "opus-5.5", blind: "opus-5.5", judge: "opus-5.5", fix: "opus-5.5", compare: "opus-5.5" } },
  B_premium_for_art: { why: "premium only for artistic decisions (the idea and its layout, the professional critique, the comparison); description and reading on the middle model", status: "estimate, not tested", route: { plan: "sonnet-5.5", concepts: "opus-5.5", produce: "opus-5.5", blind: "sonnet-5.5", judge: "opus-5.5", fix: "sonnet-5.5", compare: "opus-5.5" } },
  C_premium_judges_only: { why: "the middle model makes; the premium model only judges and compares", status: "estimate, not tested", route: { plan: "sonnet-5.5", concepts: "sonnet-5.5", produce: "sonnet-5.5", blind: "sonnet-5.5", judge: "opus-5.5", fix: "sonnet-5.5", compare: "opus-5.5" } },
  D_cheap_makers: { why: "cheap models make (not ruled out for creative work by price: to be tested blind); the premium model judges", status: "estimate, not tested", route: { plan: "haiku-5.5", concepts: "haiku-5.5", produce: "sonnet-5.5", blind: "haiku-5.5", judge: "opus-5.5", fix: "sonnet-5.5", compare: "opus-5.5" } },
  E_openai_mix: { why: "for comparison: OpenAI mini makes, GPT-5.4 judges", status: "estimate, not tested (token counts differ)", route: { plan: "gpt-5.4-mini", concepts: "gpt-5.4-mini", produce: "gpt-5.4-mini", blind: "gpt-6-luna", judge: "gpt-5.4", fix: "gpt-5.4-mini", compare: "gpt-5.4" } },
};

const AI_IMAGE = { usd: 0.19, share: 0.25 };
const scenarios = [
  { name: "every ad fixed once, 80% approved", fix: 1, approve: 0.8 },
  { name: "half fixed, 80% approved", fix: 0.5, approve: 0.8 },
  { name: "every ad fixed once, 60% approved", fix: 1, approve: 0.6 },
  { name: "half fixed, 90% approved", fix: 0.5, approve: 0.9 },
];
const out: Record<string, unknown> = { tokens: TOK, prices: PRICE, aiImage: AI_IMAGE, architectures: {} };
for (const [k, a] of Object.entries(ARCH)) {
  const r = a.route;
  const steps = Object.fromEntries((Object.keys(TOK) as Step[]).map((s) => [s, Math.round(usd(s, r[s]) * 1e4) / 1e4]));
  const base = usd("plan", r.plan) + usd("concepts", r.concepts) + usd("produce", r.produce) + usd("blind", r.blind) + usd("judge", r.judge);
  const fixCycle = usd("fix", r.fix) + usd("blind", r.blind) + usd("compare", r.compare);
  const per = scenarios.map((s) => {
    const attempt = base + s.fix * fixCycle + AI_IMAGE.share * AI_IMAGE.usd;
    return { scenario: s.name, attempt: Math.round(attempt * 1e4) / 1e4, perApproved: Math.round((attempt / s.approve) * 1e4) / 1e4 };
  });
  (out.architectures as Record<string, unknown>)[k] = { why: a.why, status: a.status, route: r, steps, firstCritiqued: Math.round(base * 1e4) / 1e4, fixCycle: Math.round(fixCycle * 1e4) / 1e4, per };
}
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out.architectures as Record<string, { firstCritiqued: number; fixCycle: number; per: { perApproved: number }[] }>)) console.log(k.padEnd(22), "first", v.firstCritiqued.toFixed(3), "fix cycle", v.fixCycle.toFixed(3), "per approved", v.per.map((p) => p.perApproved.toFixed(3)).join(" / "));
