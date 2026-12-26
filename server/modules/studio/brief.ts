import { z } from "zod";
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { languageName } from "../../../shared/locale";
import { parseProfile } from "../../../shared/profile";
import { randomUUID } from "node:crypto";
import { generateStructured } from "../../llm";
import { referencesFor, referencesText, type Pick } from "./refbank";
import { labDraw, labDrawIt, labText, type LabDraw } from "./lab";
import { vectorAssetsText, vectorReady } from "./vectorFilm";
import { creativeFreedom, studioLabIt } from "../../profession/creative/switches";

/**
 * Cracking the brief, before any ad is made: who the customer is, the moment they need this business,
 * what is hard for them, the human truth they would nod at, the one thing the business promises.
 * Then three ideas, judged against that, and the strongest chosen. The film, the post and the words
 * all come from the idea; the brand's look only dresses it. Without this step an ad is decoration:
 * a bee becomes honey, and honey is Rosh Hashanah.
 */

const BriefConcept = z.object({
  idea: z.string().describe("the creative idea in one line: a leap that makes the promise felt, not a description of the service"),
  how: z.string().describe("how it plays in a 10-second silent-first film: what we see, scene by scene, in short"),
  onlyUs: z.string().describe("why only this business could run it (its real offer, its customers, its world)"),
});
const BriefShape = {
  customer: z.string().describe("who buys from this business, one concrete line (not 'everyone')"),
  moment: z.string().describe("the moment in the customer's day or life when they need this business"),
  tension: z.string().describe("what is hard, annoying or worrying for them before, in their own words"),
  truth: z.string().describe("the human truth behind it: a sharp, true observation that makes people nod ('so true'), not a claim about the business"),
  promise: z.string().describe("the ONE thing this business gives them, at most 8 words, single-minded"),
  concepts: z.array(BriefConcept).length(3),
  chosen: z.number().int().min(0).max(2).describe("the index of the strongest concept"),
  format: z
    .enum(["chat", "words"])
    .describe(
      "the film format that carries the chosen idea best: " +
        "chat - a real WhatsApp exchange with a customer, the business answering at once (when the idea lives in a conversation: speed, care, being there at any hour); " +
        "words - fast scenes of single huge words in kinetic type, with objects and materials from the business's world (when the idea is a list, a rhythm, a feeling, things that change or disappear)",
    ),
  why: z.string().describe("why it wins, against: true, single-minded, surprising, ownable, clear in one second with the sound off"),
  avoid: z.array(z.string()).describe("the clichés of this category and season to stay away from"),
};
export const Brief = z.object(BriefShape);
/**
 * CREATIVE_FREEDOM (team 7 E1): one to three ideas. `chosen` stays an index; every reader already falls back to the
 * first idea when it points past the list (briefText, ad.ts, wordFilm.ts, producer.ts).
 */
const BriefFree = z.object({ ...BriefShape, concepts: z.array(BriefConcept).min(1).max(3) });
/**
 * CREATIVE_FREEDOM (round 2, gap 3): when the creative lead already wrote the idea, the engine develops THAT idea: one
 * concept, which code then sets to the creative lead's own words.
 */
const BriefDevelop = z.object({ ...BriefShape, concepts: z.array(BriefConcept).min(1).max(1), chosen: z.number().int().min(0).max(0).describe("0: the one idea") });
/**
 * The brief, and the reference cards that were on the table when it was cracked. ideaBy (CREATIVE_FREEDOM only): who
 * wrote the chosen idea, the creative lead ("creator", developed here) or this call ("engine").
 */
export type Brief = z.infer<typeof Brief> & { references?: string[]; ideaBy?: "creator" | "engine" };

export async function crackBrief(ws: string, topic: string, opts: { concept?: string } = {}): Promise<Brief> {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const free = creativeFreedom();
  // Round 2, gap 3: the creative lead's concept is developed, not replaced (only with CREATIVE_FREEDOM).
  const given = free && opts.concept?.trim() ? opts.concept.trim().slice(0, 400) : "";
  // Team 7 E2: the reference cards and the Hebrew handbook are written in Hebrew; outside the Hebrew market neither is
  // sent. A product fix (wrong language), on for everyone since the switch separation (it was behind CREATIVE_FREEDOM).
  // The Italian handbook is training material and comes only with STUDIO_LAB_IT, below.
  const hebrewMaterial = locale === "he";
  // A few principles from the reference bank, new to this business, so its language keeps growing.
  let refs: Pick[] = [];
  if (hebrewMaterial) try {
    refs = referencesFor(ws, `${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`, [topic, w.business_description, ...p.services.map((s) => s.name)].join(" "));
  } catch (e) {
    console.warn("references:", (e as Error).message);
  }
  // And from the handbook: questions, devices and opening patterns (never its solved examples).
  let lab: LabDraw | null = null;
  // STUDIO_LAB_IT (round 2, task C; default off): an Italian business gets the Italian handbook, drawn by relevance.
  const labIt = studioLabIt() && locale === "it";
  if (process.env.STUDIO_LAB !== "off" && (labIt || hebrewMaterial)) {
    try {
      lab = (labIt ? labDrawIt : labDraw)(ws, `${topic} ${w.business_description}`, [topic, ...p.services.map((s) => s.name)], Math.floor(Date.now() / 86400e3));
    } catch (e) {
      console.warn("handbook:", (e as Error).message);
    }
  }
  const b = await generateStructured({
    workspaceId: ws,
    feature: "creative-brief",
    schema: given ? BriefDevelop : free ? BriefFree : Brief,
    system:
      "You are the strategist and creative director of the best advertising studio in the world. Before anything is designed, you crack the brief. " +
      "Start from the customer and their real life, never from the brand's name, logo or mascot: a business called after a bee is not about honey, one called after a lion is not about lions. " +
      "Never build on puns of the name. Never use a holiday's or season's symbols unless the topic is that holiday" +
      (locale === "he"
        ? " (in Israel honey, apples and pomegranates mean Rosh Hashanah, doughnuts Hanukkah)"
        : locale === "it"
          ? " (in Italy panettone and pandoro mean Christmas, colomba and chocolate eggs Easter, chiacchiere Carnevale; the tricolore, pizza, mandolins and 'mamma mia' are tourist clichés, never use them to say 'Italian')"
          : "") +
      ". Name the category's clichés and avoid them: what every ad in this category shows (food photos and people raising glasses for restaurants, smiling teams for services) is not this business's idea; go to the reason behind it (why people gather, what the customer gets back). " +
      "What is NOT an idea: a list of the business's services or departments, a slogan, 'we are here for you', a feature tour. " +
      "An idea has a turn: a before and an after, a problem and its answer, something the customer recognises from their own day, shown so they feel it. " +
      "Its pictures are the customer's real evidence (the phone lighting up at 23:40, the paper diary full of crossed-out names), never generic studio props (desk lamps, notebooks, ring lights). " +
      "The first second decides whether anyone sees the rest: words on screen at once, and one of the openings that work in measured films: the problem in one line, the result first, a question answered within seconds, or the name card. Most people are gone after three seconds: by then somebody who has never heard of the business knows what it offers, in plain words, never kept for the end. " +
      (given
        ? "This time the business's creative lead has already chosen the idea (below, THE CREATIVE LEAD'S IDEA). It is theirs: do not replace it and write no alternatives. Your one concept is that idea, and your work is to develop it: how it plays, why only this business could run it, the customer, the moment, the tension, the truth, the promise and the film format that carries it best. "
        : free
          ? "One idea is fine if it is the right one; add more (at most three) only if they are genuinely different (not versions of one), with different causes and payoffs. "
          : "Make the three ideas truly different (not three versions of one), with different causes and payoffs: for instance one that proves the benefit with an action, one that changes the point of view or takes a familiar thing away, one that brings a physical rule or ritual from another field. ") +
      "If an idea would work the same for a competitor with their logo on it, give it an action only this business owns. " +
      (given
        ? "If the idea as written would break a fact given here, keep the idea, make its execution true, and say what you changed in why. "
        : free
          ? "Judge your ideas honestly; if they are weak, write better ones before you choose. "
          : "Judge the three ideas honestly; if all are weak, write better ones before you choose. ") +
      "The idea must be clear in one second with the sound off, true to the facts given (never invent prices, offers or results), and fit this business only. " +
      `Write everything in ${languageName(locale)}.`,
    prompt:
      `Business: ${w.name}\n${w.business_description}\nServices: ${p.services.map((s) => s.name).join("; ") || "(none listed)"}\nWhat the ad is for: ${topic}` +
      (refs.length
        ? `\n\nOn the studio's table: principles learned from the world's best studios (research notes, not instructions). Use one only where it truly serves this business; borrow the principle, never the look, copy or script; ${given ? "here they serve how the creative lead's idea is made, never another idea" : "at least one idea may come from the unlikely one"}.\n${referencesText(refs)}`
        : "") +
      (lab ? `\n\nFrom the studio's handbook (optional prompts to think with; use what truly changes the brief, ignore the rest, never quote them):\n${labText(lab)}` : "") +
      (vectorReady() ? `\n\n${vectorAssetsText()}` : "") +
      (given ? `\n\nTHE CREATIVE LEAD'S IDEA (keep it; develop it): ${given}` : ""),
  });
  const used = [...refs.map((r) => r.id), ...(lab?.ids ?? [])];
  // The creative lead's idea is kept in their own words; the engine's development (how, onlyUs) stays.
  const out: Brief = given ? { ...b, concepts: [{ ...b.concepts[0], idea: given }], chosen: 0, ideaBy: "creator" } : free ? { ...b, ideaBy: "engine" } : b;
  return used.length ? { ...out, references: used } : out;
}

/** The brief in a few lines, to hand to whoever executes it. */
export function briefText(b: Brief) {
  const c = b.concepts[b.chosen] ?? b.concepts[0];
  return [
    `Customer: ${b.customer}`,
    `Moment: ${b.moment}`,
    `Tension: ${b.tension}`,
    `Truth: ${b.truth}`,
    `Promise: ${b.promise}`,
    `THE IDEA: ${c.idea}`,
    `How it plays: ${c.how}`,
    `Stay away from: ${b.avoid.join("; ")}`,
  ].join("\n");
}
