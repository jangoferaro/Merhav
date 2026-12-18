/**
 * 7D.10 part 7: the free readiness check of a paid fix experiment, made strict.
 *
 * 7D.9's check accepted "at least one critique": the dry run had the same STUDIO_TRACK=professional as the real run,
 * got one critique, no comparison, and passed; the real run then could not critique the fix. Now the dry run must
 * show the whole path the money is meant to buy, in the exact configuration of the real run:
 *   - the same environment (every variable that changes behaviour, compared one by one);
 *   - when the first critique sends the piece back: a fix, measured by code, then a second FULL critique (blind
 *     viewer and judge), the judge comparing both versions (two pictures of the ad);
 *   - a version chosen by the comparison and delivered as that choice; nothing ready without evidence;
 *   - under the cap, with no stop.
 */
export const BEHAVIOUR_ENV = ["STUDIO_TRACK", "PIPELINE_FIXES", "CRITIQUES_PER_PIECE", "DESIGN_AUTOFIX", "DESIGN_AUTO_CRITIQUE", "DESIGN_CODE_CLOSE"] as const;

export type DryResult = {
  stopped: string | null;
  spentUsd: number;
  critiques: { round: number; blind: boolean; verdict: string | null; compared?: boolean }[];
  scripted?: { kind: string; images?: number }[];
  steps: { step: string; out: string }[];
  choice?: { productionId: string; ready: boolean; outcome?: string } | null;
  delivered?: { pieceId: string | null; status: string };
  env?: Record<string, string | null>;
};

export function readiness(r: DryResult, o: { capUsd: number; realEnv: Record<string, string | undefined>; dryEnv: Record<string, string | null | undefined> }): { ok: boolean; why: string[] } {
  const why: string[] = [];
  for (const k of BEHAVIOUR_ENV) if ((o.realEnv[k] ?? null) !== (o.dryEnv[k] ?? null)) why.push(`environment differs: ${k} is ${o.realEnv[k] ?? "unset"} in the real run, ${o.dryEnv[k] ?? "unset"} in the check`);
  if (r.stopped) why.push(`stopped: ${r.stopped}`);
  if (r.spentUsd > o.capUsd) why.push(`spent $${r.spentUsd} over the cap $${o.capUsd}`);
  const first = r.critiques[0];
  if (!first || !first.blind || !first.verdict) why.push("no full first critique (blind viewer and judge)");
  if (first?.verdict && first.verdict !== "ready_for_owner") {
    if (!r.steps.some((s) => s.step === "revise_layers")) why.push("the critic asked for a fix and no fix was rendered");
    if (!r.steps.some((s) => s.step === "revise_layers" && /Measured after the fix/.test(s.out))) why.push("the fix was not measured against what it asked");
    const second = r.critiques[1];
    if (!second || !second.blind || !second.verdict) why.push("no second FULL critique of the fix (blind viewer and judge)");
    if (!second?.compared) why.push("the second critique did not compare the two versions");
    const judges = (r.scripted ?? []).filter((c) => c.kind === "judge");
    if (r.scripted && (judges.length < 2 || (judges[1].images ?? 0) < 2)) why.push("the comparing judge did not get both versions as pictures");
    if (!r.choice?.outcome) why.push("no version was chosen by the comparison");
    else if (r.delivered?.pieceId !== r.choice.productionId) why.push(`the delivered piece ${r.delivered?.pieceId} is not the chosen one ${r.choice.productionId}`);
  }
  if (r.delivered?.status === "ready" && !r.choice?.ready) why.push("delivered as ready without the evidence");
  return { ok: why.length === 0, why };
}
