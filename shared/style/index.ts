import type { Locale } from "../locale";
import type { Style } from "./types";
import { STYLE_HE } from "./he";
import { STYLE_IT } from "./it";

export type { Style } from "./types";

/** Each market's writing rules; a market without its own gets only the language-neutral basics. */
const STYLES: Partial<Record<Locale, Style>> = { he: STYLE_HE, it: STYLE_IT };

const BASIC: Style = {
  customer:
    "Answer first, briefly, in natural language. At most one question per message and only when needed. Never re-ask what the customer already said. If the owner's instructions say to find something out, ask once at a natural moment, never in reply to a simple question or a thank-you. No sales pitch on every reply. At most one emoji.",
  owner: "Lead with the bottom line. Do routine work without asking. Gather decisions into one short list at the end.",
  content: "Concrete and specific to this business. No clichés or empty superlatives ({banned}). At most two emojis in a caption, none in an article.",
  banned: [],
};

export const styleFor = (locale: Locale): Style => STYLES[locale] ?? BASIC;

/** Registers a market's style (the Italian session adds STYLE_IT). */
export function registerStyle(locale: Locale, style: Style) {
  STYLES[locale] = style;
}

export const contentRules = (s: Style) => s.content.replace("{banned}", s.banned.map((b) => `"${b}"`).join(", ") || "none listed");

const EMOJI = /\p{Extended_Pictographic}/gu;

/** Deterministic checks on written copy; each problem is a short instruction for the editor pass. */
export function lintCopy(text: string, s: Style, opts: { maxEmoji: number }): string[] {
  const problems: string[] = [];
  const found = s.banned.filter((b) => text.includes(b));
  if (found.length) problems.push(`Remove these clichés: ${found.map((b) => `"${b}"`).join(", ")}.`);
  const emojis = text.match(EMOJI)?.length ?? 0;
  if (emojis > opts.maxEmoji) problems.push(`Use at most ${opts.maxEmoji} emoji (now ${emojis}).`);
  if (/[א-ת]+\/[יהת](?![א-ת])/.test(text)) problems.push("Replace slash gender forms (like ספר/י) with plural forms.");
  if (/\b[a-zà-ù]+\/[aeoi]\b/i.test(text)) problems.push("Replace slash gender forms (like caro/a) with neutral wording.");
  if (/!{2,}/.test(text)) problems.push("No repeated exclamation marks.");
  return problems;
}
