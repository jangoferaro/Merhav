/**
 * Owner decision (copy in the direct route): when the owner asks the creative lead (Alon / Luca) for a post, story or
 * reel directly (plan_production / produce_piece / revise_piece), the words are written by the business's own
 * copywriter (Adi / Noemi), in the one copy call that was anonymous before (writeCopy). Same number of calls: one
 * structured call, and the house editor pass only when the house check finds a problem, exactly as before.
 *
 * What changed for this route only (writeCopy, used by every other route, is untouched):
 *  - who writes: the installed copywriter (name, role, the owner's standing instructions and rules), as in the concept
 *    call (design/concepts.ts). Paused, or without the permission her own work needs (knowledge, the same test as the
 *    concept call), she does not write as herself: a neutral copy voice with the same facts. Her tools are not changed.
 *  - what she knows: the business's voice and facts as her own agent turn has them (shared/profile.ts profilePrompt:
 *    contact, hours, booking, service notes and durations, what must never be promised) and a connected WhatsApp line.
 *  - the idea: the creative lead's brief, named as his, with his concept and call to action word for word.
 *  - a revision: the words of the version before, with the owner's fix, so they are changed and not rewritten blind.
 *  - the shape: no lead-in question, no word caps, no forced counts; a `contact` line on the image (templates.ts).
 */
import { z } from "zod";
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { languageName } from "../../../shared/locale";
import { parseProfile, profilePrompt } from "../../../shared/profile";
import { writeContent } from "../../writing";
import { deniedTools } from "../../precedence";
import { listAgents, type Agent } from "../agents";
import { creativeFreedom } from "../../profession/creative/switches";
import { CopySchema } from "./index";
import { briefDirection, type ProBrief } from "./production";
import type { PieceCopy } from "./keepWords";

export const PieceCopySchema = z.object({
  setup: z.string().describe("words above the headline, when the piece needs them; may be empty"),
  headline: z.string().describe("the main line on the image"),
  sub: z.string().describe("a supporting line; may be empty; *asterisks* around the words that matter most"),
  cta: z.string().describe("the action, as it reads on the image's button; may be empty when the piece needs none"),
  contact: z
    .string()
    .default("")
    .describe("the business's real contact detail shown on the image on its own line (a phone or WhatsApp number, a booking link), copied exactly from the business details; empty when the image shows none"),
  caption: z.string().describe("the post's caption, with the offer and how to book or contact (the real detail from the business details)"),
  hashtags: z.array(z.string()).describe("relevant hashtags without #, local and niche"),
  scenes: z.array(z.object({ headline: z.string(), sub: z.string() })).describe("for a video: its scenes in order, short text each; for a still image it may be empty"),
  music: CopySchema.shape.music,
  imagePrompt: CopySchema.shape.imagePrompt,
});

/** The words of a version, as kept with it (media meta `words`) and handed to the next revision. */
export type PreviousWords = { words: PieceCopy; from: string };

/** The installed copywriter who may write now, or null (none installed, paused, or without her work's permission). */
export function pieceCopywriter(ws: string): Agent | null {
  const a = listAgents(ws).find((x) => x.catalog_key === "copywriter");
  if (!a || a.paused) return null;
  if (!a.tools.includes("knowledge") || (deniedTools(a.id) as string[]).includes("knowledge")) return null;
  return a;
}

function previousText(p: PreviousWords) {
  const w = p.words;
  const lines = [
    w.setup && `setup: ${w.setup}`,
    `headline: ${w.headline}`,
    w.sub && `sub: ${w.sub}`,
    w.cta && `cta: ${w.cta}`,
    w.contact && `contact: ${w.contact}`,
    w.caption && `caption: ${w.caption}`,
    w.hashtags?.length ? `hashtags: ${w.hashtags.join(", ")}` : "",
    w.scenes?.length ? `scenes: ${w.scenes.map((s) => `${s.headline} / ${s.sub}`).join(" | ")}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/** The request of the direct route's copy call (exported for the tests). */
export function pieceCopyRequest(ws: string, b: ProBrief, format: "post" | "story" | "reel", previous?: PreviousWords) {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description, profile, whatsapp_from FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string; whatsapp_from?: string };
  const p = parseProfile(w.profile);
  const agents = listAgents(ws);
  const lead = agents.find((x) => x.catalog_key === "creative" && !x.paused)?.name.split(" · ")[0].trim() || "the creative lead";
  const me = pieceCopywriter(ws);
  const wa = (w.whatsapp_from ?? "").replace(/^whatsapp:/, "").trim();
  const system = [
    me ? `You are "${me.name}", the copywriter of the business "${w.name}".` : `You write the words of social media pieces for the business "${w.name}".`,
    w.business_description ? `About the business: ${w.business_description}` : "",
    profilePrompt(p, creativeFreedom() ? { adVoice: true } : undefined),
    wa ? `WhatsApp (connected: the business receives and answers there): ${wa}` : "",
    me?.description ? `Your role: ${me.description}` : "",
    me?.instructions ? `Instructions from the business owner (follow them where they concern the words; tool names in them do not apply here):\n${me.instructions}` : "",
    me?.rules ? `Your rules: ${me.rules}` : "",
    `Now you write the words of one ${format} that ${lead} (the creative lead) planned for the owner: the words on the image, the caption and the hashtags. This piece takes one set of words, the one you would choose. ` +
      `The idea is ${lead}'s: keep it and write from it; where the brief gives a line or a call to action, keep its words unless they break a fact. On an image, words are read at a glance. ` +
      `When the piece asks people to get in touch, the action and the real detail (a phone or WhatsApp number, a booking link) go where the viewer decides, copied exactly from the business details. ` +
      `Never invent a contact, a price, an offer, a date or a claim, and never promise what the business says it does not. Write in ${languageName(locale)} only.`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const prompt = [
    `Format: ${format}`,
    `The brief from ${lead}:\n${briefDirection(b)}`,
    previous ? `The words of the version before (the owner's fix is in the "Fix:" lines above: change what it asks, keep the rest):\n${previousText(previous)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { system, prompt };
}

/** The direct route's copy: one call (plus the house editor pass only when the house check finds a problem). */
export async function writePieceCopy(ws: string, b: ProBrief, format: "post" | "story" | "reel", previous?: PreviousWords) {
  const { system, prompt } = pieceCopyRequest(ws, b, format, previous);
  return writeContent({
    workspaceId: ws,
    feature: "studio",
    schema: PieceCopySchema,
    maxEmoji: 1,
    textOf: (c) => [c.setup, c.headline, c.sub, c.cta, c.contact, c.caption, ...c.scenes.flatMap((x) => [x.headline, x.sub])].join("\n"),
    system,
    prompt,
  });
}
