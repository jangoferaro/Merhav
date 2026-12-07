/**
 * Hebrew is written without vowels, so a speech engine guesses: "לך" can be lekha (to a man) or
 * lakh (to a woman), and many words have two readings. Before Hebrew is spoken, Claude adds full
 * niqqud, reading the conversation to know whom we address. The letters themselves must come back
 * unchanged; if they don't, the plain text is spoken instead.
 * NIQQUD_MODEL (default: the main model); HEBREW_NIQQUD=off disables it.
 */
import { llm, recordUsage } from "../llm";
import { ENV } from "../env";

const MARKS = /[֑-ׇ]/g;
export const stripNiqqud = (s: string) => s.replace(MARKS, "");
const letters = (s: string) => stripNiqqud(s).replace(/\s+/g, "");

const cache = new Map<string, string>();

export const niqqudEnabled = () => process.env.HEBREW_NIQQUD !== "off" && Boolean(process.env.ANTHROPIC_API_KEY);

export async function addNiqqud(text: string, opts: { workspaceId?: string; context?: string } = {}): Promise<string> {
  if (!/[א-ת]/.test(text) || !niqqudEnabled()) return text;
  const key = `${opts.context ?? ""}\u0000${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const model = process.env.NIQQUD_MODEL || ENV.model;
  try {
    const res = await llm().messages.create(
      {
        model,
        max_tokens: 4000,
        system: [
          "You add full Hebrew niqqud (vowel points, including dagesh and shin/sin dots) to a text that a speech engine will read aloud, so every word is pronounced correctly in natural modern Israeli Hebrew.",
          "Change nothing else: the same letters in the same order, the same spaces, punctuation, digits and any non-Hebrew text. Output only the vocalized text, with no comment.",
          "The speaker is a woman (first person feminine).",
          "Gender of the person addressed: decide from the conversation context. If the customer spoke about themself in feminine forms (אני פנויה, רציתי לשאול אם אני יכולה), vocalize second-person forms as feminine (לָךְ, אוֹתָךְ, שֶׁלָּךְ); if in masculine forms, as masculine (לְךָ, אוֹתְךָ, שֶׁלְּךָ). Plural forms stay plural. If there is no clue, prefer the reading that fits the text's own forms.",
          "Read numbers' surrounding words naturally; vocalize names in their common Israeli pronunciation.",
        ].join("\n"),
        messages: [{ role: "user", content: `${opts.context ? `Conversation so far (for context only, do not output it):\n${opts.context.slice(-1500)}\n\n` : ""}Text to vocalize:\n${text}` }],
      },
      { timeout: 15_000 }
    );
    if (opts.workspaceId) recordUsage(opts.workspaceId, "niqqud", res.usage, model);
    const out = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    // Safety: the letters must be exactly the ones we sent.
    if (letters(out) !== letters(text)) {
      console.warn(`niqqud rejected: letters changed (${text.length} chars), speaking plain text`);
      return text;
    }
    cache.set(key, out);
    if (cache.size > 3000) cache.clear();
    return out;
  } catch (e) {
    console.warn("niqqud:", (e as Error).message);
    return text;
  }
}
