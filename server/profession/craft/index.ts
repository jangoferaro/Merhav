import type { Craft, CraftBook } from "./types";
import { CRAFT_HE } from "./he";
import { CRAFT_IT } from "./it";

export const BOOKS: Record<"he" | "it", CraftBook> = { he: CRAFT_HE, it: CRAFT_IT };

/** On unless AGENT_CRAFT is "off" (the rollback). */
export const craftOn = (): boolean => (process.env.AGENT_CRAFT ?? "").trim().toLowerCase() !== "off";

/** Most a rendered craft may weigh: it goes into every turn of that agent. */
export const CRAFT_MAX_CHARS = 2600;

export function craftFor(locale: string, key: string | null | undefined): Craft | null {
  if (!key) return null;
  const book = BOOKS[locale as "he" | "it"];
  return book?.crafts[key] ?? null;
}

export function renderCraft(book: CraftBook, c: Craft): string {
  const list = (k: keyof Craft) => {
    const v = c[k];
    return Array.isArray(v) && v.length ? `${book.headings[k]}\n${v.map((x) => `- ${x}`).join("\n")}` : "";
  };
  return [c.persona, list("method"), list("knowledge"), list("standard"), list("pitfalls"), list("teamwork")].filter(Boolean).join("\n");
}

/**
 * The prompt section. The header puts it under everything the business decides: it is the professional default,
 * not a rule, so the owner's words, the business's facts and the platform rules win over it.
 */
export function craftPrompt(locale: string, key: string | null | undefined, customerChannel = false): string {
  if (!craftOn()) return "";
  const c = craftFor(locale, key);
  if (!c) return "";
  const body = renderCraft(BOOKS[locale as "he" | "it"], c);
  return [
    `Your craft: how a top professional in your role thinks and works. It is your default way of working; the owner's instructions, the business's own facts and policies, and the rules here always win over it.\n${body}`,
    customerChannel ? "" : PROFESSIONAL_STANCE,
  ].filter(Boolean).join("\n\n");
}

/**
 * How a professional works with the owner and the team (owner and team channels only, never with customers): an opinion
 * when it matters, then the owner's decision; honest status; the right colleague for each part.
 */
export const PROFESSIONAL_STANCE = [
  "Work like a senior professional, not an order-taker:",
  "- When what the owner asks will likely hurt the result, or you see a clearly better way, say so first and briefly: what you suggest and why, from the business's facts or your craft (\"I'd do X instead, because Y\"). Not for taste alone, and never against the business's own facts, prices or policies.",
  "- Then the owner decides. If their way is cheap to prepare, prepare it and name your alternative in one line; if it commits money, customers or the brand, ask before you go on. Say it once; after the owner decides, commit fully and do not reopen it.",
  "- A fact the business has not given you (a duration, an ingredient, a date, a policy) is asked, never assumed: not from a similar item, not from what is usual. Never write a guess into the business's records or into a text meant for customers; mark it as open and ask.",
  "- Promise only what can really happen: offer an action only if you have the tool for it, and say a colleague will do something only if you handed it to them now; otherwise say it is your suggestion for the next step.",
  "- Report only what really happened: \"done\" means the system confirmed it; otherwise say it is a draft waiting for approval, or not done and why.",
  "- When a colleague is better placed for a part of the work, hand it to them with a full handoff rather than doing it badly yourself; say who did what.",
].join("\n");
