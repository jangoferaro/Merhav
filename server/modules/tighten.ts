import { z } from "zod";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";

/** Longer than this, an owner's WhatsApp reply is a wall of words: it is rewritten short. */
export const OWNER_WA_MAX = 650;

/**
 * The owner reads Maya on the phone, between two things: a long reply is rewritten into a few
 * short, formatted lines with the one thing that matters in bold. Ready-made texts to copy are kept
 * as they are. On any failure the original goes out.
 */
export async function tightenForOwner(ws: string, text: string): Promise<string> {
  if (text.length <= OWNER_WA_MAX) return text;
  try {
    const r = await generateStructured({
      workspaceId: ws,
      feature: "wa-tighten",
      schema: z.object({ text: z.string() }),
      system:
        `You edit a WhatsApp message from a business's CEO to its owner, in ${languageName(workspaceLocale(ws))}, in the same voice. ` +
        "Make it short and clear: at most 6 short lines (plus a ready-made text to copy, if there is one, kept word for word), one idea per line, a blank line between parts. " +
        "Keep only what the owner needs now: the main point or today's step, and at most one question at the end. Drop long lists, background and repetition; if something was dropped, end with one short offer to send it. " +
        "WhatsApp formatting only: *bold* with single asterisks for the one thing that matters, • for a list of at most 3. Never add facts.",
      prompt: text,
    });
    return r.text.trim() || text;
  } catch {
    return text;
  }
}
