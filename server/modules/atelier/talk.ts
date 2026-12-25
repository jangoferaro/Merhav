/**
 * One conversation of a maker at work (a page, job.ts; a film, ../reel/job.ts), held by its purse: it ends with the
 * answer that comes nearest to the end of its share, no answer is begun that the purse is not likely to carry, and when
 * it has grown heavy the maker gets up and comes back to the desk as it stands.
 */
import { pricesOf, runToolLoop, type ToolImpl } from "../../llm";
import { thinking } from "./brain";

/**
 * How much the designer may think and write for one dollar, in tokens, beside what it reads and the pictures it buys: in
 * rehearsal 119,000 went with $3.67 and nine pictures. It is told this number, not a share of a purse and not how many
 * answers: one single answer there was 71,000 long, 66,000 of it thought, and took the whole second round with it.
 */
export const ROOM = 33_000;
/** Pictures that are made and not yet on the page would be money thrown away: with so much more of the purse they may still be put in their place. */
const PLACING = 0.08;
/** What the first answer of a conversation is counted at: everything on the desk is read before a word is written. */
const FIRST = 0.25;
/** Kept for the last look at the page (glance.ts), when the last answer has been paid. */
const LOOK = 0.05;
/** What the designer hears when a conversation begins and after every answer: what there is still room for in this round, its thinking counted in. */
const tally = (left: number, said = { all: 0, thought: 0 }) => {
  const n = (x: number) => (x < 500 ? "0" : `${Math.round(x / 1000)},000`), long = said.all > 8000;
  return `(${long ? `Your last answer took ${n(said.all)} tokens, ${n(said.thought)} of them in thought. ` : ""}About ${n(left)}${long ? "" : " tokens"} are left of this round${left < Math.max(12_000, long ? said.all * 0.7 : 0) ? ": write down now what is decided, without thinking it over again" : ""}.)`;
};
/**
 * A conversation is read again, whole, at every step: a long one costs more for its past than for its work. Past this
 * size the designer gets up and comes back to the desk as it stands, best just after writing something down.
 */
const HEAVY = 110_000;
const CUT = (done: number) => `(Your last answer grew longer than one answer may be, its thinking included, and was cut off. ${done ? "What is answered here was done; what came after it was not kept. Go on from there, in shorter pieces." : "Nothing of it was kept. Decide now, and write it down."})`;

/** Until the maker is done (true) or this part's money is (false); null when there was not enough to begin. */
export async function conversation(o: {
  ws: string;
  feature: string;
  system: string;
  tools: ToolImpl[];
  /** The whole purse in dollars, the part of it that is gone (0 to 1), and how much of it may be gone when this conversation ends. */
  purse: number;
  gone: () => number;
  until: number;
  /** The tool that was used last. */
  last: () => string;
  steps: number;
  effort: "medium" | "high";
  /** What they are told, without what is left (that is added here). */
  open: string;
  /** Nothing is on the desk yet. */
  first: boolean;
  /** The desk as it is now, for whoever comes back to it for the n-th time. */
  desk: (sat: number) => string;
}): Promise<boolean | null> {
  const { purse, gone, until } = o, all = o.tools.map((t) => t.name), from = gone(), left = () => (until - gone()) * purse * ROOM;
  let said: { all: number; thought: number } | undefined, sat = 0, answers = 0, at = from, anew = 0, over = false;
  /**
   * A part ends with the answer that comes nearest to its end. And no answer is begun that the purse is not likely to
   * carry: one cut off by the budget in its middle is paid for, and what it was writing is lost. The budget holds back
   * the price of reading the whole conversation anew, whether that will be needed or not, so that has to be there too.
   */
  const enough = (tokens = 0) => {
    const g = gone();
    if (g > at) [answers, at] = [answers + 1, g];
    const next = answers ? (g - from) / answers : FIRST / purse, held = tokens * anew;
    const bought = /^(make_picture|cut_out|touch_up)$/.test(o.last());
    return (over = (bought ? g >= Math.min(1, until + PLACING) : g + next / 2 >= until) || (1 - g - next * 0.8) * purse < LOOK + held);
  };
  if (enough()) return null;
  const went = await thinking((model) => {
    anew = pricesOf(model).cacheWrite / 1e6;
    return runToolLoop({
      workspaceId: o.ws, feature: o.feature, model, system: o.system, keepSystem: true, history: [{ role: "user", content: `${o.open}\n\n${tally(left())}` }], tools: o.tools,
      maxIterations: o.steps, effort: o.effort, outputTask: "page", onCut: CUT,
      enough,
      onAnswer: (s) => void (said = s),
      note: () => tally(left(), said),
      stages: {
        key: (tokens = 0) => String(tokens > HEAVY * (/^((write|edit)_(file|film)|draw_(mark|name)|edit_drawing)$/.test(o.last()) ? 1 : 1.4) ? ++sat : sat),
        tools: (k) => (k === "0" && o.first ? null : all),
        card: async () => o.desk(sat),
      },
    });
  });
  return !over && !went.stopped;
}
