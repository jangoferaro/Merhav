/**
 * Alon/Luca, after R3 (diagnostic close, 2026-12-21). CREATIVE_FREEDOM only; off, nothing here is used and every
 * request is byte-identical to before.
 *
 * Finding (R3, AI readers + the owner's reading + the opened key): an idea whose card carried only "what is seen" was
 * often not understood at a cold read (3 of 10), while every card that carried its words was (6 of 6); several of the
 * unclear ideas were the most original ones once explained. The weakness was mostly in how the idea was PRESENTED to the
 * next person, not in the idea: the line it stands on and the link to the business were missing from the record.
 *
 * So the concept record of the team call gets descriptions for its fields and two OPTIONAL fields:
 *  - keyLine: the words the idea stands on, exactly as they would appear (empty when the picture says it alone);
 *  - offerCue: how a viewer who knows nothing recognises what is offered.
 * They present an idea that already exists; they never shape it. No field is required, no count, no structure for the
 * work itself: a picture without words, a single plain line and a simple direct idea all stay fully valid.
 *
 * Also here, for both markets alike (no case, no market favoured): the team thinks as professionals of the
 * business's own market, in its language from the start, never adapting an idea from another market.
 */
import { z } from "zod";

const f = z.string().trim().min(12).max(600);

export const PRESENTED_CONCEPT = z.object({
  insight: f.describe("The human truth about these people that the idea rests on (a fact from the brief, an observation, or a guess said as a guess)"),
  need: f.describe("What the customer needs"),
  promise: f.describe("What the business can credibly promise, from its verified details only"),
  seen: f.describe(
    "What a person scrolling past sees and reads in the finished ad, in plain words: the picture, and any words on it that carry the idea (quote them in the ad's language). Someone who has not read the brief should be able to tell what is offered and by whom. Not the reasoning behind the idea."
  ),
  keyLine: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("The words the idea stands on (a headline, a question, a word on an object), exactly as they would appear, in the ad's language. Leave it out when the picture says it alone: an idea does not need words."),
  offerCue: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("How a viewer who knows nothing about this business recognises what it offers: the word, object, place or price in the ad that points to it. One short phrase."),
  copyRole: f.describe("What the words do, and what they leave to the picture"),
  execution: f.describe("How it is made with our tools"),
  costEstimate: z.string().trim().min(2).max(200).describe('e.g. "free: photo + type", "$0.04 AI edit (owner\'s approval)"'),
});

/** The sentence that tells the team what the two fields are for (and are not for). */
export const PRESENTATION_RULE = `Present each idea so the designer and the owner get it at once: in seen, what the viewer actually sees and reads; in keyLine, the words the idea stands on, if it stands on words; in offerCue, what tells a stranger what is on offer. These fields present the idea; they do not shape it. A picture without words, one plain line, a simple direct idea: all are fine.
`;

const MARKET: Record<"he" | "it", string> = {
  he: "Work as professionals of the Israeli market: think of the idea in Hebrew from the start, out of the culture, humour, habits and everyday details of this place and these people. Never adapt or translate an idea from another market.",
  it: "Work as professionals of the Italian market: think of the idea in Italian from the start, out of the culture, humour, habits and everyday details of this place and these people. Never adapt or translate an idea from another market.",
};
export const marketLine = (locale: string): string => MARKET[locale === "it" ? "it" : "he"];

/** The presentation lines of a stored concept, for the designer's and the owner's view ("" fields left out). */
export function presentedLines(concept: object | undefined): string[] {
  if (!concept) return [];
  const c = concept as { keyLine?: unknown; offerCue?: unknown };
  if (typeof c.keyLine !== "string" && typeof c.offerCue !== "string") return [];
  const k = typeof c.keyLine === "string" ? c.keyLine.trim() : "";
  const o = typeof c.offerCue === "string" ? c.offerCue.trim() : "";
  return [k ? `key line: ${k}` : "", o ? `what tells a stranger the offer: ${o}` : ""].filter(Boolean);
}
