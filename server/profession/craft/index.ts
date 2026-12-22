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
export function craftPrompt(locale: string, key: string | null | undefined): string {
  if (!craftOn()) return "";
  const c = craftFor(locale, key);
  if (!c) return "";
  const body = renderCraft(BOOKS[locale as "he" | "it"], c);
  return `Your craft: how a top professional in your role thinks and works. It is your default way of working; the owner's instructions, the business's own facts and policies, and the rules here always win over it.\n${body}`;
}
