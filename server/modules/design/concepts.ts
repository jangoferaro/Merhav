/**
 * 7D.5 parts 6/7: concepts before looks, and references by principle.
 *
 * The collaboration of Alon (creative lead), Tamar (designer) and Adi (copywriter) on an ad, at three costs:
 *   solo   Tamar writes the concepts herself with Alon's method (propose_directions with a concept each): free.
 *   team   ask_concept_team: Alon's insight-to-idea and Adi's copy role in ONE structured call (not three agent
 *          turns, each with its own system prompt and tools). About $0.05-0.15.
 *   full   ask_teammate to Alon and to Adi: two full agent turns. Only when the owner asks for their work by name.
 * Tamar stays the designer: she weighs the concepts, may reject all of them, and produces the chosen one.
 *
 * References: retrieved for the job by the brief and by facet (principle, emotion, composition, execution),
 * from any industry; what was retrieved is kept on the job, and a concept that applies one names it and its
 * principle. Only the analysis text is used: no picture of a reference is fetched or reproduced.
 */
import { z } from "zod";
import { generateStructured } from "../../llm";
import { db } from "../../db";
import { DesignDirection, conceptProblems, directionProblems, saveDirections } from "./directions";
import { refsFor, type DesignRef } from "./library";
import { queryTokens } from "./glossary";
import { tokens } from "../studio/refbank.js";
import type { AdJob } from "./adJob";
import fs from "node:fs";
import { listAgents, type Agent } from "../agents";
import { catalogPerson } from "./peers";
import { workspaceLocale } from "../../locale";
import { memoriesPrompt } from "../memory";
import { learningsFor, learningsText } from "./learnings";
import { visualLanguageText } from "./visualLanguage";
import { studioAdvice } from "../../studio7d15/studioGuidance";
import { creativeCards, creativeFreedom } from "../../profession/creative/switches";
import { deniedTools } from "../../precedence";
import { PRESENTED_CONCEPT, PRESENTATION_RULE, marketLine } from "../../profession/creative/presentation";

export type Facet = "brief" | "principle" | "emotion" | "composition" | "execution" | "industry" | "goal" | "materials" | "visual";
export type Retrieved = { id: string; facet: Facet; score: number; principle: string; industry: string; evidence: string; /** 7D.7: the facets that matched and the medium the reference was made in. */ facets?: Facet[]; medium?: Medium; /** 7D.5-D: what reached the model: text only, or text and a licensed thumbnail. */ passedAs?: "text" | "text+thumbnail"; passedChars?: number };
export type Medium = "still" | "motion";

/**
 * 7D.7: the medium a reference was made in. The 6C units are motion studies; a reference tagged with a motion
 * device (kinetic type, a transition, a loop) is motion too. The research references (identity, packaging,
 * advertising, photography, print) are stills.
 */
const MOTION_TAGS = new Set(["kinetic-type", "stop-motion", "transition", "loop", "morph", "title-sequence", "micro-animation", "minimal-animation", "meaning-in-motion", "parallax", "reveal"]);
export const refMedium = (r: DesignRef): Medium => (r.origin === "units-6c" || r.tags.some((t) => MOTION_TAGS.has(t)) ? "motion" : "still");

/**
 * The facets of a job's query and how much each weighs. 7D.6 found the 02 references all at 0.45, all motion
 * studies, matched by one facet: the brief is written in Hebrew and the references in English, and a still ad
 * was served animation principles. Now: the brief, the industry, the commercial goal, the emotion, the raw
 * materials (the photo reading, in English) and the brand's visual language each score on the fields that carry
 * them; the scores add up (a reference that fits on several counts beats one strong word), and one count alone is
 * not a fit; a reference made in
 * another medium keeps a part of its score (its principle may still carry over, and that is said); below the
 * floor nothing is returned, and the team works without references.
 */
const FIELDS: Record<Facet, (r: DesignRef) => string> = {
  brief: (r) => [r.challenge, r.idea, r.area, ...r.tags].join(" "),
  principle: (r) => [r.principle, r.idea, r.learnWithoutCopying].join(" "),
  emotion: (r) => [r.strength, r.observed, r.idea].join(" "),
  composition: (r) => [r.observed, r.execution].join(" "),
  execution: (r) => [r.execution, r.apply].join(" "),
  industry: (r) => [...r.industries, r.area, r.work, ...r.tags].join(" "),
  goal: (r) => [r.challenge, r.strength].join(" "),
  materials: (r) => [r.observed, r.execution, ...r.tags].join(" "),
  visual: (r) => [r.observed, r.execution, r.strength].join(" "),
};
/**
 * Words that say nothing about a design ("in", "the", "of", "with": 7D.7 found them matching on their own, so an
 * Italian yoga brief "fitted" a Hebrew Haggadah). English, Italian and Hebrew function words.
 */
const STOP = new Set(
  "the a an and or of in on at to for with by from as is are be it its this that these those into onto over under about all any some more most very just not no only also than then so such can will one two first new out up off per via behind near top left right bottom il lo la le gli i un una uno di del della dei delle da in con su per tra fra che e o al alla ai agli dal dalla sul sulla nel nella non più come anche ma se ogni את של על עם אל גם כל לא או זה זו הוא היא הם הן אם כי מה יותר רק כמו בלי עד אחד אחת".split(" ")
);
const keep = (qt: Set<string>) => new Set([...qt].filter((w) => w.length >= 3 && !STOP.has(w)));
const WEIGHT: Record<Facet, number> = { brief: 1, principle: 1, emotion: 1, composition: 0.8, execution: 0.8, industry: 1.2, goal: 0.6, materials: 1, visual: 0.6 };
/** How much of its score a reference made in the other medium keeps. */
export const OTHER_MEDIUM = 0.6;
/** Below this summed score a reference is not given (calibrated on the ten businesses in server/refRetrieval.test.ts). */
export const MIN_SCORE = 0.9;
/** A reference must fit on at least this many counts (one shared word in one field is chance, not fit). */
export const MIN_FACETS = 2;

/**
 * References for a job, by facet. Industry is never a filter (a bakery may learn from an airline), it adds to the
 * score. Returns at most k, each with the facets that matched; nothing when nothing reaches the floor.
 */
export function retrieveRefs(q: Partial<Record<Facet, string>>, k = 4, o: { medium?: Medium; min?: number; market?: string } = {}): { ref: DesignRef; hit: Retrieved }[] {
  const per = new Map<string, { ref: DesignRef; sum: number; facets: { facet: Facet; s: number }[] }>();
  // T9: with a market, only the references that reach it, each in that market's version.
  const refs = refsFor(o.market);
  for (const [facet, text] of Object.entries(q) as [Facet, string][]) {
    const qt = keep(queryTokens(text ?? ""));
    if (!qt.size || !FIELDS[facet]) continue;
    for (const r of refs) {
      if (r.status !== "analysed") continue;
      const body = tokens(FIELDS[facet](r));
      let sc = 0;
      for (const w of qt) if (body.has(w)) sc++;
      const s = (sc / Math.sqrt(qt.size)) * WEIGHT[facet];
      if (s <= 0) continue;
      const e = per.get(r.id) ?? { ref: r, sum: 0, facets: [] };
      e.sum += s;
      e.facets.push({ facet, s });
      per.set(r.id, e);
    }
  }
  const floor = o.min ?? (o.medium ? MIN_SCORE : 0);
  return [...per.values()]
    .map((e) => {
      const medium = refMedium(e.ref);
      const score = Math.round(e.sum * (o.medium && medium !== o.medium ? OTHER_MEDIUM : 1) * 100) / 100;
      const top = [...e.facets].sort((a, b) => b.s - a.s);
      return { ref: e.ref, hit: { id: e.ref.id, facet: top[0].facet, facets: top.map((f) => f.facet), medium, score, principle: e.ref.principle.slice(0, 240), industry: e.ref.industries.join(", ") || e.ref.area, evidence: e.ref.evidence } as Retrieved };
    })
    .filter((x) => x.hit.score > 0 && x.hit.score >= floor && (!o.medium || (x.hit.facets?.length ?? 0) >= MIN_FACETS))
    .sort((a, b) => b.hit.score - a.hit.score)
    .slice(0, k);
}

/** The medium of a delivery: a reel or a video is motion, every other format is a still. */
export const deliveryMedium = (format?: string, platform?: string): Medium => (/reel|video|motion|animation|tiktok/i.test(`${format ?? ""} ${platform ?? ""}`) ? "motion" : "still");

/** Keeps what was retrieved for a job (and why), so the report can say which principle was applied. */
export function recordRetrieved(ws: string, jobId: string, hits: Retrieved[]) {
  const row = db().prepare("SELECT refs FROM ad_jobs WHERE id = ? AND workspace_id = ?").get(jobId, ws) as { refs: string } | undefined;
  if (!row) return;
  const had = JSON.parse(row.refs || "[]") as Retrieved[];
  const ids = new Set(had.map((h) => h.id));
  db().prepare("UPDATE ad_jobs SET refs = ? WHERE id = ? AND workspace_id = ?").run(JSON.stringify([...had, ...hits.filter((h) => !ids.has(h.id))]), jobId, ws);
}

const TeamConcept = DesignDirection.extend({
  concept: DesignDirection.shape.concept.unwrap(),
  /** The reference whose principle this concept applies, if any (its id from the list given), and how. */
  reference: z.object({ id: z.string(), principleApplied: z.string().min(10).max(300) }).nullable(),
});
const TeamOut = z.object({ concepts: z.array(TeamConcept).length(3) });
/** CREATIVE_FREEDOM (team 7 E1): one to three concepts; one is enough when it is the right one. */
const TeamOutFree = z.object({ concepts: z.array(TeamConcept.extend({ concept: PRESENTED_CONCEPT })).min(1).max(3) });

/**
 * 7D.7: the professional method of each role. It stays ours (the craft), and the business's own agents are layered
 * on it: their name, role, the owner's standing instructions to them and their rules, as installed and as the owner
 * changed them. Before 7D.7 this call named "Alon" and "Adi" from a fixed text and read none of the installed agents:
 * a change the owner made to the copywriter's instructions never reached the ad.
 */
const METHOD = {
  creative: "the creative lead: finds the human insight behind the purchase, the customer's real need, the promise the business can credibly make, and ONE advertising idea that turns them into something seen",
  copywriter: "the copywriter: decides what the words do (the copy's role) and what they leave to the picture, and writes the headline and the lines",
} as const;

const RULES_COUNT = `Give three concepts that differ in substance: a different insight or need or promise, and a different idea. A new colour, font, crop or photo treatment is NOT a new concept.
`;
/** CREATIVE_FREEDOM: the same rules without a demanded count. */
const RULES_COUNT_FREE = `One idea is fine if it is the right one; add more (at most three) only if they are genuinely different: a different insight or need or promise, and a different idea. A new colour, font, crop or photo treatment is NOT a new concept.
`;
const RULES_REST = `An idea is not a fact from the brief said again: "each one makes something for the other" is the offer; an idea is what you do with it (a tension, a twist, a picture that makes the viewer feel it). For each concept say in idea what you ADD to the facts.
Rules: state only facts from the business's verified details (prices, hours, offers); never invent a price, a date, an offer or a contact. The designer works with free local tools (the owner's photo, local processing, cut-out, sets built in code, typography); a paid AI picture or edit only when it adds real artistic value, with its cost.
Each concept also has the craft fields (composition, typography, colour, materiality, imagery) so the designer can weigh it.
References are given as principles from other work, any industry: you may apply one principle (name it); never copy a look. With no reference given, work without one.`;
/** CREATIVE_FREEDOM (after R3): the presentation rule, and the team works from its own market's culture and language. */
const rules = (locale = "he") => (creativeFreedom() ? RULES_COUNT_FREE + PRESENTATION_RULE + RULES_REST + `\n${marketLine(locale)}` : RULES_COUNT + RULES_REST);

export type TeamMember = { role: keyof typeof METHOD; name: string; description: string; instructions: string; rules: string; agentId: string | null; /** Gap 4: the installed agent may not work now (paused or without its permission); a neutral voice of the role speaks instead. */ neutral?: "paused" | "no_permission" };

/**
 * Round 2, gap 4 (a permissions fix, on for everyone): the permission each role needs to take part in the concept call, the same one its
 * own work needs (the creative lead's studio, the copywriter's knowledge). Read from server state only.
 */
const NEEDS: Record<keyof typeof METHOD, string> = { creative: "studio", copywriter: "knowledge" };
/** The role's neutral voice: no person, no installed instructions, nobody's name on the concepts. */
const NEUTRAL: Record<keyof typeof METHOD, string> = { creative: "A neutral creative voice", copywriter: "A neutral copy voice" };
function unavailable(a: Pick<Agent, "id" | "paused" | "tools">, role: keyof typeof METHOD): TeamMember["neutral"] | null {
  if (a.paused) return "paused";
  const need = NEEDS[role];
  if (!a.tools.includes(need) || (deniedTools(a.id) as string[]).includes(need)) return "no_permission";
  return null;
}

const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** The business's own creative lead and copywriter, as installed (and as the owner changed them); the built-in roles where the team has none. */
export function conceptMembers(ws: string): TeamMember[] {
  const agents = listAgents(ws);
  // T9: the market's catalogue person (Alon/Adi in Hebrew, Luca/Noemi in Italian), never another market's.
  const loc = workspaceLocale(ws);
  const fallback = { creative: catalogPerson(loc, "creative"), copywriter: catalogPerson(loc, "copywriter") } as const;
  return (["creative", "copywriter"] as const).map((role) => {
    const a = agents.find((x) => x.catalog_key === role);
    // Gap 4: a paused agent, or one without the role's permission, does not speak in this call. A permissions fix, on
    // for everyone since the switch separation (it was behind CREATIVE_FREEDOM).
    const off = a ? unavailable(a, role) : null;
    if (off) return { role, name: NEUTRAL[role], description: "", instructions: "", rules: "", agentId: null, neutral: off };
    return a
      ? { role, name: a.name, description: a.description, instructions: a.instructions, rules: a.rules, agentId: a.id }
      : { role, name: fallback[role], description: "", instructions: "", rules: "", agentId: null };
  });
}

/** The system text of the combined call: each member's method, then what the business set for them. */
export function conceptSystem(ws: string, members = conceptMembers(ws)): string {
  const who = members.map((m) =>
    [
      `${m.name}, ${METHOD[m.role]}.`,
      m.description ? `  Their role in this business: ${cap(m.description, 300)}` : "",
      m.instructions ? `  The owner's standing instructions to ${m.name} (follow them where they concern the ideas or the words; tool names in them do not apply in this answer):\n  ${cap(m.instructions, 1500).replace(/\n/g, "\n  ")}` : "",
      m.rules ? `  ${m.name}'s rules: ${cap(m.rules, 600)}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  );
  const prefs = memoriesPrompt(ws);
  const learned = learningsFor(ws, ["owner_pref", "brand_pref"]);
  const lang = visualLanguageText(ws);
  return [
    `You are two people of this business's team working together in one answer.`,
    ...who,
    rules(workspaceLocale(ws) as string),
    prefs,
    learned.length ? `What this business has learned about its owner and its brand (keep to it unless the brief says otherwise):\n${learningsText(learned)}` : "",
    lang ? `The brand's visual language:\n${cap(lang, 1500)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The owner's photo for the team, small: enough to see the material, the light and the clutter (about 600 image tokens). */
export async function photoForTeam(ws: string, mediaId: string): Promise<{ mime: "image/jpeg"; data: string } | null> {
  if (!mediaId || process.env.CONCEPT_PHOTO === "0") return null;
  const { getMedia, mediaPath } = await import("../studio");
  const m = getMedia(ws, mediaId);
  if (!m || !/^image\/(png|jpeg|webp)$/.test(m.mime) || !fs.existsSync(mediaPath(m))) return null;
  const sharp = (await import("sharp")).default;
  const buf = await sharp(mediaPath(m)).rotate().resize(PHOTO_SIDE, PHOTO_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
  return { mime: "image/jpeg", data: buf.toString("base64") };
}
/** Long side of the photo the team sees. */
export const PHOTO_SIDE = 768;

/** The retrieval query of a job: every facet the job knows (7D.7). */
export function jobQuery(ws: string, j: AdJob, facets: Partial<Record<Facet, string>> = {}): Partial<Record<Facet, string>> {
  const b = j.brief;
  const p = j.photo;
  const lang = visualLanguageText(ws);
  return {
    brief: `${b.sells} ${b.audience}`,
    industry: b.sells,
    goal: b.goal,
    emotion: b.desire,
    principle: `${b.stopper} ${b.unique}`,
    ...(p ? { materials: `${p.composition} ${p.light} ${p.productQuality} ${p.commercialPotential}` } : {}),
    ...(lang ? { visual: cap(lang, 600) } : {}),
    ...Object.fromEntries(Object.entries(facets).filter(([, v]) => v?.trim())),
  };
}

/**
 * CREATIVE_FREEDOM (round 2, gap 2): the team's own concepts of the round before, sent back with the designer's
 * rejection, so a second round can keep, improve or replace them instead of starting blind. "" when there are none.
 */
export function earlierConceptsText(earlier: DesignDirection[]): string {
  if (!earlier.length) return "";
  return [
    "Your concepts from the round before (the designer rejected them, her reason is above). They are still yours: you may keep one as it is, improve it, or replace them all with better ones; the designer judges the new set as usual.",
    ...earlier.map((d, k) => `${k + 1}. ${d.name}: ${d.idea}${d.concept ? ` (insight: ${d.concept.insight}; promise: ${d.concept.promise})` : ""}`),
  ].join("\n");
}

export async function conceptTeam(ws: string, j: AdJob, question: string, facets: Partial<Record<Exclude<Facet, "brief">, string>> = {}, more: { earlier?: DesignDirection[] } = {}): Promise<{ ok: true; id: string; shown: DesignDirection[] } | { ok: false; problems: string[] }> {
  const b = j.brief;
  const free = creativeFreedom();
  // 7D.7: retrieval by every facet of the job, in the delivery's medium, with a floor (nothing rather than noise).
  const hits = retrieveRefs(jobQuery(ws, j, facets), 4, { medium: deliveryMedium(j.delivery?.format, j.delivery?.platform), market: workspaceLocale(ws) === "it" ? "it" : "he" });
  const { refsForModel } = await import("./refVisuals");
  const given = await refsForModel(hits.map((h) => h.ref));
  recordRetrieved(ws, j.id, hits.map((h) => { const p = given.passed.find((x) => x.id === h.hit.id); return { ...h.hit, passedAs: p?.as ?? "text", passedChars: p?.chars ?? 0 }; }));
  const d = j.delivery;
  const members = conceptMembers(ws);
  const photo = await photoForTeam(ws, j.mediaId).catch(() => null);
  const prompt = [
    `The owner asked: ${j.request}`,
    `Brief (the designer's reading; "unknown" means not known): sells ${b.sells}; audience ${b.audience}; goal ${b.goal}; what stops a viewer ${b.stopper}; what makes them want it ${b.desire}; unique ${b.unique}.`,
    photo ? "Picture 1 is the owner's photo, small. Look at it yourselves: the designer's reading below is hers." : !j.mediaId ? "The owner gave no photo for this ad: no idea may rely on the owner's photo or show a picture as their real product." : "",
    j.photo ? `The owner's photo, as the designer read it: composition ${j.photo.composition}; light ${j.photo.light}; product ${j.photo.productQuality}; distractions ${j.photo.distractions}; commercial potential ${j.photo.commercialPotential}.` : "",
    d ? `Delivery: ${d.platform}, ${d.format} ${d.width}x${d.height}, ${d.language}. Verified facts: ${d.facts.join("; ") || "none"}. Real contact: ${d.business.contact.join("; ") || "none"}.` : "",
    `The designer asks: ${question}`,
    // CREATIVE_FREEDOM (gap 2): the earlier set, only when given (default: "" and filtered out).
    free && more.earlier?.length ? earlierConceptsText(more.earlier) : "",
    hits.length
      ? `References (principles to learn from: composition, light, idea, type, visual language; never a look to copy${hits.some((h) => h.hit.medium === "motion") ? "; a reference marked motion was made to move: take its principle, not its movement" : ""}):\n${given.text}${hits.map((h) => `\n(${h.ref.id}: ${h.hit.medium}, fits on ${h.hit.facets?.join(", ")})`).join("")}`
      : "References: none fits this job well enough; work without one.",
    // 7D.15 K2: professional guidance for Alon and Adi, behind PROFESSIONAL_GUIDANCE (default off: "" and filtered out).
    studioAdvice(ws, "concepts", { hasPhoto: !!j.mediaId, kind: j.kind }),
    // CREATIVE_CARDS: the creative lead's knowledge at a new concept only (default off: "" and filtered out).
    creativeCards() ? await (await import("../../profession/creative/cards")).creativeCardsFor(ws, { stage: "concepts", kind: j.kind }) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const images = [...(photo ? [photo] : []), ...given.images.map((i) => ({ mime: i.source.media_type as "image/jpeg" | "image/png", data: i.source.data }))];
  const out = await generateStructured({ workspaceId: ws, feature: "design_concepts", schema: free ? TeamOutFree : TeamOut, system: conceptSystem(ws, members), prompt, effort: "medium", task: "creative", maxTokens: 9000, minTokens: 6000, ...(images.length ? { images } : {}) });
  const ds: DesignDirection[] = out.concepts.map(({ reference, ...c }) => ({ ...c, ...(reference ? { reference } : {}) }) as DesignDirection);
  const known = new Set(hits.map((h) => h.ref.id));
  const problems = [
    // CREATIVE_FREEDOM: at least one; the pairwise checks still apply whenever there are two or more.
    ...directionProblems(ds, free ? 1 : 3),
    ...conceptProblems(ds),
    ...restatedFacts(ds, b),
    ...out.concepts.filter((c) => c.reference && !known.has(c.reference.id)).map((c) => `"${c.name}" names a reference that was not given (${c.reference!.id})`),
  ];
  if (problems.length) return { ok: false, problems };
  const neutral = members.filter((m) => m.neutral);
  const { id, shown } = saveDirections(ws, j.request, ds, { source: `${members.map((m) => m.name).join(" + ")} (one combined call${members.some((m) => m.agentId) ? ", the business's own agents" : ""}${neutral.length ? `; ${neutral.map((m) => `the ${m.role} is ${m.neutral === "paused" ? "paused" : "without permission"}: a neutral voice, not the agent`).join("; ")}` : ""})` });
  return { ok: true, id, shown };
}

/**
 * 7D.7 part 5: a concept whose advertising idea is the brief's own words again is a restatement, not an idea.
 * Measured in code: most of the idea's words already in the brief's offer and unique point. Refused with the reason;
 * the team writes again (no idea is rewritten here).
 */
export function restatedFacts(ds: DesignDirection[], b: AdJob["brief"]): string[] {
  const words = (t: string) => new Set([...tokens(t)].filter((w) => w.length >= 3 && !STOP.has(w)));
  const brief = words(`${b.sells} ${b.unique}`);
  if (brief.size < 4) return [];
  return ds.flatMap((d) => {
    const idea = words(d.idea);
    if (idea.size < 3) return [];
    let shared = 0;
    for (const w of idea) if (brief.has(w)) shared++;
    return shared / idea.size >= RESTATED ? [`"${d.name}": its idea repeats the brief (${Math.round((shared / idea.size) * 100)}% of its words are the offer's own): say what the concept adds to the facts`] : [];
  });
}
/** Share of an idea's words that may come from the brief's offer before it counts as a restatement. */
export const RESTATED = 0.7;
