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
  // RC check E01: a chat step that was cut off at the chat cap (a long document in the owner's chat: production allowed
  // 32,000) is made once more with this allowance. Only then: every ordinary step still reserves the chat cap.
  long: 32000,
  // The website designer: the idea of a page with the plan and the orders for its pictures, or all of its files, in one
  // answer. In rehearsal the first of them took 42,000 with its thinking; cut at 32,000 there would have been no page.
  page: 64000,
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

/**
 * 7D.8: when a turn's money cannot pay another step, the module that knows the work may write the closing message
 * itself, in code, from its records (the ad job: pieces, checks, critique, cost). Returns null when it has nothing
 * true to say (then the turn asks the model for its closing answer, as before).
 */
type Closer = (ws: string) => Promise<string | null>;
let closer: Closer = async () => null;
export const setBudgetCloser = (c: Closer) => {
  closer = c;
};
export const closeInCode = (ws: string) => closer(ws);
/** On unless DESIGN_CODE_CLOSE=0. */
export const codeCloseOn = () => process.env.DESIGN_CODE_CLOSE !== "0";

/**
 * 7D.5 fix (after the lab stop of 15.12): what is kept for the steps still ahead is priced as they will really
 * be billed, not at the worst case of the call being made now.
 *
 * Before, the final answer was kept at this call's whole input priced as a cache write, so one conversation was
 * held twice at the dearest price (once as this call's input, once as the finish's) although the finish reads it
 * from the cache (1/25 of that price); and the critique was kept at 2.7x its measured cost. In the stopped run
 * that held $0.4168 for steps that really cost about $0.13, and refused a creative step the business could pay.
 *
 * What is kept ahead is a forecast that steers the size of this step. It never replaces a reservation: every call
 * (the critique and the finish included) still reserves its own full worst case before it runs, so the hard cap
 * is exactly as strict as before. If a later step cannot be paid when it comes, the turn closes with a written
 * answer (see the agent loop), it never stops with an error.
 */
export const CRITIQUES_PER_PIECE = 2;
/**
 * 7D.5-D experiment tracks (scripts/studio-lab/phase7d5d/tiers.json). Only the lab's run sets STUDIO_TRACK, in the
 * child process of the approved experiment; the customer path never sets it and keeps CRITIQUES_PER_PIECE. The
 * professional track: one critique of a piece (then one targeted fix and the finish). Models and routing unchanged.
 */
export const STUDIO_TRACKS = { professional: { critiques: 1 } } as const;
export const studioTrack = () => (process.env.STUDIO_TRACK === "professional" ? "professional" : null);
export const critiquesPerPiece = () => (studioTrack() === "professional" ? STUDIO_TRACKS.professional.critiques : CRITIQUES_PER_PIECE);
/** Measured (7D.4 acceptance, the same model): what the steps still ahead really wrote. */
export const MEASURED_AHEAD = {
  /** the critic's larger call wrote at most 2,000 tokens (pairs cost $0.091 and $0.097) */
  criticOutTokens: 2000,
  /** the critic's two calls read about 9,000 and 14,000 characters and one picture each */
  criticInChars: [9000, 14000],
  /** closing answers wrote 249 to 1,029 tokens */
  finalOutTokens: 1100,
  /** the most a step and its tool results added to the conversation (cache writes per step: 711 to 8,106) */
  growthTokens: 8000,
};
/** Head-room on every measured figure. */
export const AHEAD_MARGIN = 1.5;

export type Prices = { output: number; cacheRead: number; cacheWrite: number };
/**
 * Money kept for what must still happen. conversationTokens: the conversation as it is now (the finish reads it
 * from the cache). The critique is a fresh call (its input is not cached): priced at the cache-write price.
 */
export function aheadUsd(i: { keep: readonly ("critique" | "final")[]; conversationTokens: number; model: Prices; critic: Prices }) {
  const m = MEASURED_AHEAD;
  const critique = i.keep.includes("critique")
    ? (m.criticInChars.reduce((s, c) => s + Math.ceil(c / 2.5) + 1600, 0) * i.critic.cacheWrite + m.criticInChars.length * m.criticOutTokens * AHEAD_MARGIN * i.critic.output) / 1e6
    : 0;
  const final = i.keep.includes("final") ? (i.conversationTokens * i.model.cacheRead + m.growthTokens * i.model.cacheWrite + m.finalOutTokens * AHEAD_MARGIN * i.model.output) / 1e6 : 0;
  return { critique, final, total: critique + final };
}

/**
 * Spot2-1 follow-ups (the owner asked for the corrected post AND a story in one message, in he and it): the post was
 * delivered ready, then two optional improvement rounds of it were paid for, and the story, made and critiqued, was cut
 * off by the cap before it could be delivered. The request's completion comes first: before an optional round, what
 * each requested format that is still missing needs is kept (requestPlan.ts). This is the forecast it keeps, priced as
 * the steps are billed (like aheadUsd), plus, once, the whole worst case of the request's last step (its input at the
 * cache-write price): a cap refuses a step whose worst case does not fit, so that much must still be free at the end.
 * A forecast only: it never replaces a reservation, it does not change any cap, and no required step is refused by it.
 *
 * Measured (spot2-1 G1/K1 turn 2): one more format made as an adaptation took 4 to 7 agent steps (start, compose, a
 * look or a fix, finish) and one critique pair; the designer's conversation was 45,000 to 58,000 tokens.
 */
export const FORMAT_AHEAD = { steps: 4, stepOutTokens: 2000, defaultConversationTokens: 50_000 };
export function formatAheadUsd(i: { formats: number; openJobSteps?: number; conversationTokens: number; model: Prices; critic: Prices }) {
  const m = MEASURED_AHEAD;
  const step = (i.conversationTokens * i.model.cacheRead + m.growthTokens * i.model.cacheWrite + FORMAT_AHEAD.stepOutTokens * AHEAD_MARGIN * i.model.output) / 1e6;
  const critique = aheadUsd({ keep: ["critique"], conversationTokens: 0, model: i.model, critic: i.critic }).critique;
  const perFormat = FORMAT_AHEAD.steps * step + critique;
  const lastStepWorst = ((i.conversationTokens + m.growthTokens) * i.model.cacheWrite + OUTPUT_FLOOR * i.model.output) / 1e6;
  const formats = Math.max(0, i.formats);
  const total = formats ? formats * perFormat + (i.openJobSteps ?? 0) * step + lastStepWorst : 0;
  return { step, critique, perFormat, lastStepWorst, total, round: critique + step };
}

/** The size of a business's agent conversation as last measured by the loop (its next call reads about this much). */
const lastConversation = new Map<string, number>();
export const noteConversation = (ws: string, tokens: number) => {
  if (tokens > 0) lastConversation.set(ws, tokens);
};
export const conversationTokensOf = (ws: string) => lastConversation.get(ws) ?? FORMAT_AHEAD.defaultConversationTokens;
