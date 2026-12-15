/**
 * 7D.5 part 4: how much a model call may write, decided per call instead of a fixed allowance.
 *
 * Before, every agent step reserved 32,000 output tokens (the acceptance runner lowered it to a fixed 12,000):
 * at $20 a million that is $0.64 (or $0.24) held for a step that usually writes 500 to 3,000 tokens, so a
 * business near its cap was refused a step it could easily afford, and a step late in a job could spend the
 * money the critique and the final answer needed.
 *
 * Now the allowance of a call is the smallest of:
 *   - what the caller asked for;
 *   - the cap of its task (planning, choosing, a creative step, a targeted fix, the critique, the final answer);
 *   - what the remaining budget can pay, after the call's own input and after the money kept for the steps that
 *     must still happen (the critique and the final answer of an open job).
 * The worst case of the call (its input plus the whole of this allowance) is still reserved before it runs:
 * the guarantee is unchanged, only the allowance is no longer blind. A call that cannot get even the floor
 * is not made, with the reason (never a silent cut).
 */

/** Output allowance per task, thinking included (adaptive thinking writes into the same allowance). */
export const OUTPUT_CAPS = {
  planning: 6000, // read the brief and the photo, start the job, propose directions
  choosing: 5000, // choose a direction or a method: a short reason
  creative: 12000, // a layer document (a tool input of 2-5k tokens) with its thinking
  fix: 6000, // a targeted change (revise_layers) to a piece already made
  critique: 6000, // the critic's structured judgement
  final: 3000, // the closing answer to the owner
  chat: 16000, // anything else (ordinary conversation)
} as const;
export type OutputTask = keyof typeof OUTPUT_CAPS;
/** Below this a step cannot do useful work (a cut tool input is never run): refuse instead. */
export const OUTPUT_FLOOR = 1500;

export type Fit = { ok: true; maxTokens: number; limitedBy: "asked" | "task" | "budget" } | { ok: false; why: string };

/**
 * remainingUsd: what the tightest budget level still allows (null = no cap at any level).
 * inputUsd: the call's input at its worst price. outUsdPerToken: the model's output price per token.
 * reserveAheadUsd: kept for the steps that must follow (0 when this call is itself the critique or the finish).
 */
export function fitOutput(i: { task: OutputTask; askedTokens: number; remainingUsd: number | null; inputUsd: number; outUsdPerToken: number; reserveAheadUsd?: number }): Fit {
  const taskCap = OUTPUT_CAPS[i.task];
  let maxTokens = Math.min(i.askedTokens, taskCap);
  let limitedBy: "asked" | "task" | "budget" = i.askedTokens <= taskCap ? "asked" : "task";
  if (i.remainingUsd !== null) {
    const ahead = i.reserveAheadUsd ?? 0;
    const affordable = Math.floor((i.remainingUsd - ahead - i.inputUsd) / i.outUsdPerToken);
    if (affordable < maxTokens) {
      maxTokens = affordable;
      limitedBy = "budget";
    }
    if (maxTokens < OUTPUT_FLOOR) {
      const withoutAhead = Math.floor((i.remainingUsd - i.inputUsd) / i.outUsdPerToken);
      const why =
        ahead > 0 && withoutAhead >= OUTPUT_FLOOR
          ? `the remaining $${i.remainingUsd.toFixed(4)} is kept for the critique and the final answer ($${ahead.toFixed(4)}); this ${i.task} step would leave too little for them`
          : `the remaining $${i.remainingUsd.toFixed(4)} cannot pay this ${i.task} step (input $${i.inputUsd.toFixed(4)} and at least ${OUTPUT_FLOOR} output tokens)`;
      return { ok: false, why };
    }
  }
  return { ok: true, maxTokens, limitedBy };
}

/**
 * Which task the current agent step of a business is, and what must still be paid after it. Registered by the
 * module that knows (the ad job, by its phase); an unknown step is ordinary conversation with nothing kept ahead.
 */
type Resolver = (ws: string) => { task: OutputTask; reserveAhead: ("critique" | "final")[] } | null;
let resolver: Resolver = () => null;
export const setStepResolver = (r: Resolver) => {
  resolver = r;
};
export const stepOf = (ws: string) => resolver(ws) ?? { task: "chat" as OutputTask, reserveAhead: [] as ("critique" | "final")[] };
