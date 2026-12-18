/**
 * 7D.15 K2: what the studio guidance adds to each call, CALCULATED (no model, no key): characters of the advice,
 * tokens at 2.5 characters a token (the product's own safe-side rule in llm.ts, Hebrew-heavy; Italian is usually
 * cheaper per character, so this over-states it), and dollars at the routed model's list input price. The advice is
 * appended to the user prompt, after the cached system prefix, so it is paid at the full input price every call and
 * never invalidates the cache.
 *   npx tsx scripts/studio-lab/phase7d15/K2/measure.mts [out.json]
 */
import fs from "node:fs";
const { openDb, setDb, db } = await import("../../../../server/db");
const { ENV } = await import("../../../../server/env");
(ENV as { market?: unknown }).market = null;
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('m-he','x','he','pro',0), ('m-it','x','it','pro',0)").run();
process.env.PROFESSIONAL_GUIDANCE = "apply";
const G = await import("../../../../server/studio7d15/studioGuidance");
const { route } = await import("../../../../server/modules/economy/routing");
const { costOf } = await import("../../../../server/llm");
const FEATURE: Record<string, string> = { plan: "design_plan", concepts: "design_concepts", produce: "design_produce", fix: "design_fix", critic_blind: "design_critic_blind", critic_judge: "design_critic_judge" };
const rows: Record<string, unknown>[] = [];
for (const l of ["he", "it"]) {
  for (const [stage, state] of [["plan", { hasPhoto: true }], ["concepts", { hasPhoto: true, kind: "new" }], ["produce", { hasPhoto: true, kind: "new" }], ["produce", { hasPhoto: false, kind: "new" }], ["produce", { hasPhoto: true, kind: "adapt" }], ["fix", {}]] as const) {
    const s = G.selectForStage(`m-${l}`, stage, state);
    const model = route(FEATURE[stage]).model;
    const tok = G.estTokens(s.chars);
    rows.push({ locale: l, stage, state: JSON.stringify(state), ids: s.ids.join("+"), questions: s.questions, chars: s.chars, tokens_calc: tok, model, usd_per_call_calc: +costOf({ model, input: tok, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0 }).toFixed(6) });
  }
  process.env.STUDIO_CRITIC_GUIDANCE = "apply";
  for (const stage of ["critic_blind", "critic_judge"] as const) {
    const s = G.selectForStage(`m-${l}`, stage);
    const model = route(FEATURE[stage]).model;
    const tok = G.estTokens(s.chars);
    rows.push({ locale: l, stage, state: "{} (separate switch)", ids: s.ids.join("+"), questions: s.questions, chars: s.chars, tokens_calc: tok, model, usd_per_call_calc: +costOf({ model, input: tok, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0 }).toFixed(6) });
  }
  delete process.env.STUDIO_CRITIC_GUIDANCE;
}
// One new ad with a photo, no team rejection, one fix: plan + concepts + produce + fix (critic untouched).
const per = (l: string) => {
  const r = rows.filter((x) => x.locale === l);
  const pick = (stage: string, state?: string) => r.find((x) => x.stage === stage && (!state || x.state === state))!;
  const parts = [pick("plan"), pick("concepts"), pick("produce", JSON.stringify({ hasPhoto: true, kind: "new" })), pick("fix")];
  return { tokens_calc: parts.reduce((s, x) => s + (x.tokens_calc as number), 0), usd_calc: +parts.reduce((s, x) => s + (x.usd_per_call_calc as number), 0).toFixed(6), withoutFix_usd_calc: +parts.slice(0, 3).reduce((s, x) => s + (x.usd_per_call_calc as number), 0).toFixed(6) };
};
const out = { basis: "calculated: characters / 2.5 per token, list input price of the routed model; not measured", rows, perAd: { he: per("he"), it: per("it") } };
console.table(rows);
console.log(JSON.stringify(out.perAd));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
process.exit(0);
