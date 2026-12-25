/**
 * The copywriter, before anything is drawn. A post is stopped at for what it says as much as for how it looks, and a line
 * found while one is busy with a drawing is the first that came. So the words are looked for by themselves, several ways,
 * and the designer takes the one that can be seen.
 */
import { z } from "zod";
import { generateStructured, isBudgetStop } from "../../llm";
import { thinking } from "../atelier/brain";
import type { L } from "../atelier/page";
import type { PosterFormat } from "./store";

export const Words = z.object({
  reader: z.string().describe("The one person who should stop at this, where they are when they see it, and what they already think about the matter"),
  truth: z.string().describe("The one thing worth saying to them, out of what the owner told. One sentence"),
  lines: z.array(z.object({
    line: z.string().describe("The large words: two to eight of them"),
    small: z.string().describe("What stands small beside them, or empty: the fact that makes the line true (what, when, how much), up to twelve words"),
    stops: z.string().describe("In a few words: why a thumb stops at it"),
  })).min(4).max(6),
  first: z.number().describe("Which of the lines you believe in, counted from 1"),
  caption: z.string().describe("What the owner posts under the picture: two to five short lines that go on from the line and never repeat it, the last one what to do now. No hashtags here"),
  tags: z.array(z.string()).max(5).describe("Words people of this place and trade really search by; none is better than five that say nothing"),
});
export type Words = z.infer<typeof Words>;

export const WRITER = (l: L, format: PosterFormat) => `You are the copywriter of a small studio, and your ear for ${l === "he" ? "Hebrew" : "Italian"} is the best in the house. A small business wants ${format === "post" ? "a post for its page" : "a story, which is up for one day and seen for three seconds"}. You find the words, a designer makes the picture. The designer can show anything, so your line never says what will be seen: line and picture complete each other, and each alone is only half.
How lines are found: say the matter to the person as the owner would across the counter. Then look for the sentence they have said themselves ("I'll do it after the holidays"), the thing everybody in the trade knows and no customer does, the small moment before they need it, the honest thing no advertisement admits, the exact number or hour instead of the adjective. Every line of yours goes another of these ways; two that say the same in other words are one.
A line is good when it could not stand over another business, when it is understood at once by someone who does not know this one, and when a person would say it aloud. It is bad when it is a slogan, a riddle, a pun for its own sake, a question with the answer yes, or a greeting.
What the owner wants to have said is said: when they ask for an offer, a date or an opening, the line or its small words carry it, and price, day and place are exactly theirs. You invent nothing: no number, no customer, no promise, no "only today" that nobody told you.
${l === "he" ? `Everyday Israeli Hebrew, as it is spoken, never translated from English. Speak to readers in the plural (בואו, כתבו לנו). Never: "חוויה", "מושלם", "ברמה אחרת", "הגיע הזמן", "אל תפספסו", "מוזמנים".` : `Everyday Italian as it is spoken, with tu, accents written properly. Never: "esperienza unica", "non perdere", "scopri", "il tuo benessere", "a 360 gradi", "passione".`} No exclamation marks, no emoji in the lines, no dash between two halves of a sentence. Notes in English, words of the piece in their language.`;

export const askWords = (ws: string, locale: L, format: PosterFormat, brief: string): Promise<Words | null> =>
  thinking((model) => generateStructured({ workspaceId: ws, feature: "poster:words", model, schema: Words, system: WRITER(locale, format), prompt: brief, effort: "medium", task: "long", maxTokens: 6000 })).catch((e) => {
    if (isBudgetStop(e)) throw e;
    // Without the copywriter the designer writes the words, as well as may be.
    console.warn("[poster] words:", ws, (e as Error).message);
    return null;
  });

export const saysWords = (w: Words) => `FROM THE COPYWRITER
Who stops: ${w.reader}
What is worth saying: ${w.truth}
Lines:
${w.lines.map((x, i) => `${i + 1}. ${x.line}${x.small.trim() ? ` | small: ${x.small.trim()}` : ""} (${x.stops})${w.first === i + 1 ? " <- the one they believe in" : ""}`).join("\n")}
The caption: ${w.caption.trim()}${w.tags.length ? `\nHashtags: ${w.tags.map((t) => `#${t.replace(/^#/, "").replace(/\s+/g, "")}`).join(" ")}` : ""}
Take the line that can be SEEN: the one whose picture you have before your eyes. You may shorten it or turn it so that it fits the drawing, and where you have a better one, take yours. What is told in it stays true.`;
