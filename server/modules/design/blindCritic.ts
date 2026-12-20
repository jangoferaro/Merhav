/**
 * 7D.2: the independent art critic, in two steps.
 *
 *  1. Blind: the critic gets the picture and nothing else (no brief, no rationale, no business) and says
 *     what it sees: subject, reading order, the words it can read, first impression, problems.
 *  2. Informed: only then it reads the brief and the designer's rationale, and judges ten art dimensions.
 *     Every score needs evidence that points at something visible; a score without evidence is dropped
 *     to "not judged". Where the blind description and the intended idea disagree, that gap is reported.
 *
 * Without picture bytes there is no critique: the function returns "not_seen" and makes no call, so the
 * critic can never claim to have seen an image it only read about. Each round is stored (before and after
 * a fix) in design_critiques together with the technical findings.
 */
import { z } from "zod";
import { db, newId, now } from "../../db";
import { generateStructured, worstCase } from "../../llm";
import { UserError } from "../../errors";
import { headroom } from "../economy/budget";
import { route } from "../economy/routing";
import type { TechFinding } from "./techCheck";
import { workspaceLocale } from "../../locale";
import { studioAdvice, withStudioAdvice } from "../../studio7d15/studioGuidance";

export const ART_DIMENSIONS = ["originality", "composition", "hierarchy", "aesthetics", "relevance", "execution", "emotion", "commercial_clarity", "brand_fit", "memorability"] as const;
export type ArtDimension = (typeof ART_DIMENSIONS)[number];

export const BlindSeen = z.object({
  // 7D.3: what a stranger takes from the picture alone (no brief, no direction, no rationale).
  businessGuess: z.string(),
  offerSeen: z.string(),
  audienceGuess: z.string(),
  messageRead: z.string(),
  attention: z.string(),
  actionAsked: z.string(),
  feeling: z.string(),
  unclear: z.array(z.string()).max(8),
  subject: z.string(),
  readingOrder: z.array(z.string()).max(8),
  textRead: z.array(z.string()).max(40),
  composition: z.string(),
  color: z.string(),
  typography: z.string(),
  mood: z.string(),
  firstImpression: z.string(),
  problemsSeen: z.array(z.string()).max(10),
  // 7D.7: what still reads at the size a customer meets it, a post in a phone feed (picture 2 of the blind look).
  feed: z.string().optional(),
});
export type BlindSeen = z.infer<typeof BlindSeen>;

/**
 * 7D.10 part 5: after a fix, the professional critic sees BOTH versions (in a random order, as A and B, without
 * being told which is newer), the fix's goals and what code measured, and says which to keep. The decision is
 * one of these, and code checks it against the critic's own scores before anything is delivered.
 */
export const OUTCOMES = ["keep_original", "take_fix", "neither_ready", "partial_improvement", "fix_new_problems", "idea_fails"] as const;
/** 7D.10 part 6: the kinds of next step a fix can be (each has its own cost and permission: see fixTypes.ts). */
export const FIX_TYPES = ["technical", "typography", "composition", "copy_rewrite", "visual_language", "back_to_team", "method_change", "ai_edit", "reject_restart", "none"] as const;
/**
 * 7D.11: defects that make a version unfit whatever its score (a mean of good marks must not hide one of these).
 * facts: a wrong price, date, place or claim; brand: the brand missing, misspelt, unreadable or against its visual
 * language; commercial: the offer or the action unclear or missing; product: the product distorted or misshown;
 * legibility: words that matter cannot be read at feed size.
 */
export const MATERIAL = ["facts", "brand", "commercial", "product", "legibility"] as const;
export const Comparison = z.object({
  versions: z.array(z.object({ label: z.enum(["A", "B"]), score: z.number().min(1).max(10), meetsRequirements: z.boolean(), publishable: z.boolean(), strengths: z.string(), problems: z.string(), material: z.array(z.object({ kind: z.enum(MATERIAL), what: z.string() })).max(6).default([]) })).max(2),
  goals: z.array(z.object({ goal: z.string(), met: z.enum(["yes", "partly", "no"]), evidence: z.string() })).max(12),
  newProblems: z.array(z.string()).max(8),
  outcome: z.enum(OUTCOMES),
  next: z.enum(FIX_TYPES),
  why: z.string(),
});
export type Comparison = z.infer<typeof Comparison>;
/** The comparison with its labels resolved by code (which picture was the original, which the fix). */
export type ResolvedComparison = Comparison & { originalMediaId: string; fixMediaId: string; originalLabel: "A" | "B"; fixLabel: "A" | "B" };

export const ArtJudgement = z.object({
  dimensions: z.array(z.object({ dimension: z.enum(ART_DIMENSIONS), score: z.number().int().min(1).max(5).nullable(), evidence: z.string(), fix: z.string() })),
  intentGap: z.string(),
  topFixes: z.array(z.string()).max(5),
  verdict: z.enum(["ready_for_owner", "fix_first", "rethink"]),
  // 7D.4 part 6: the questions of an ad, beyond craft. Older stored rounds have none.
  ad: z
    .object({
      idea: z.string(),
      reaction: z.string(),
      desirable: z.string(),
      professional: z.string(),
      brandFit: z.string(),
      tooSimilar: z.string(),
      publishable: z.boolean(),
      oneChange: z.string(),
    })
    .optional(),
  // 7D.7 part 5: the commercial questions, each answered yes / partly / no with what in the picture shows it.
  commercial: z
    .object({
      stopsScroll: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
      emotionOrDesire: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
      ideaOwnedByBusiness: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
      wantsToContact: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
      studioWorthy: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
      restatesBrief: z.object({ answer: z.enum(["yes", "partly", "no"]), why: z.string() }),
    })
    .optional(),
  // 7D.5 part 8: the professional critic's reading, with the raw material and the business's facts in hand.
  // Facts are what is visible or measured; hypotheses (how viewers may react, what may sell) are kept apart.
  professional: z
    .object({
      photoTreatment: z.string(),
      productPreserved: z.string(),
      brandFit: z.string(),
      ideaQuality: z.string(),
      credibility: z.string(),
      facts: z.array(z.string()).max(10),
      hypotheses: z.array(z.string()).max(10),
    })
    .optional(),
  // 7D.8: two plain sentences for the business owner, in the owner's language, so the job's closing message can be
  // written by code from the critique (no model call is needed to tell the owner where the piece stands).
  forOwner: z.string().optional(),
  // 7D.10: only after a fix; see Comparison.
  comparison: Comparison.optional(),
});
/** As stored: what the critic wrote, plus (after a fix) the comparison with its labels resolved by code. */
export type ArtJudgement = z.infer<typeof ArtJudgement> & { resolved?: ResolvedComparison };

export type Picture = { mime: "image/png" | "image/jpeg"; data: Buffer };
export type Critique = { status: "not_seen"; reason: string } | { status: "critiqued"; id: string; round: number; blind: BlindSeen; judgement: ArtJudgement; dropped: ArtDimension[] };

const BLIND_SYSTEM =
  "You are an independent art director looking at a finished design for the first time. You know nothing about who made it or why. Describe only what is visible in the picture. Quote words exactly as they appear; if a word is not legible, say so instead of guessing. No praise, no judgement of intent. " +
  "Picture 1 is the design at full size; picture 2 is the same design at the size a customer meets it, a post in a phone feed. In feed, say what still reads and what is lost at that size. " +
  "Say, from the picture alone: what kind of business you think this is (businessGuess), what is offered (offerSeen), who it seems to be for (audienceGuess), the message you take away (messageRead), what pulls your eye first (attention), what you are asked to do, 'none' if nothing (actionAsked), the feeling it creates (feeling), and what is unclear (unclear). Where the picture does not tell you, say so plainly.";
const JUDGE_SYSTEM =
  "You are the same independent art director. You already described the design blind. Now read the brief and the designer's rationale and judge the design on ten dimensions, 1 (poor) to 5 (excellent). Every score must cite visible evidence (a place, an element, a word in the picture); with no visible evidence set score to null. The rationale is the designer's claim, not evidence. Report where your blind reading differs from the intended idea. Fixes are concrete changes to the picture. " +
  "Choices the designer declared on purpose (intent) are judged as choices: say whether they work, do not 'fix' them back to the usual. Being clean and legible is not originality: a familiar layout (headline, explanation, picture, button) that could belong to any business scores low on originality and memorability, however neat. Do not push every design toward more contrast, a bigger button or a safer palette unless the brief needs it. " +
  "Then answer as an ad (ad): is there an idea, or only a layout (idea); does it provoke a reaction, and which (reaction); does the product look desirable (desirable); does it look professional (professional); does it fit the brand (brandFit); is it too close to this business's earlier work, using the measured similarity when given (tooSimilar); could it be published as it is (publishable); and the single change that would improve it most (oneChange). " +
  "Then the commercial questions (commercial), each yes / partly / no with what in the picture shows it: would a person scrolling a feed stop for it (stopsScroll: judge at feed size); does it raise an emotion or a desire, not only inform (emotionOrDesire); is there an idea that belongs to THIS business, that a competitor could not run as it is (ideaOwnedByBusiness); does it make the viewer want to get in touch (wantsToContact); would the owner pay a professional studio for this piece (studioWorthy); and is its idea only the brief's facts said again, the offer restated with no added tension or twist (restatesBrief: yes means it only restates). A clean, correct layout with the facts is 'partly' at most on studioWorthy.";

const COMPARE_SYSTEM =
  " You are also comparing two versions of one ad (A and B). In comparison: for each version a score from 1 to 10 as a finished ad, whether it meets the brief's requirements, whether it could be published as it is, its strengths and its problems; for each goal the designer set, whether the change was achieved in the picture (yes / partly / no) with the visible evidence (use the measured facts); new problems that one version has and the other does not; material: for each version, every defect that makes it unfit whatever its score (facts: a wrong price, date, place or claim; brand: the brand missing, misspelt, unreadable, crowded by other text or against its visual language; commercial: the offer or the action unclear or missing; product: the product distorted or misshown; legibility: words that matter cannot be read at phone-feed size), empty when there is none; a version with one is not publishable; then the outcome: keep_original or take_fix (name them by what the goals say was changed, never by order), neither_ready (no version can be published), partial_improvement (better in part, still not ready), fix_new_problems (the change made new problems that outweigh what it fixed), idea_fails (the idea itself does not work, whatever the execution). next: the most useful next step (technical, typography, composition, copy_rewrite, visual_language, back_to_team, method_change, ai_edit, reject_restart, none). A newer version is not better because it is newer.";
const PRO_SYSTEM =
  " You are also the professional critic: you are given the brief, the owner's original photo (the raw material, picture 2), the business's verified facts and its real contact channels. Judge in professional (facts first, then hypotheses apart): the photo's treatment against the raw photo (crop, light, colour, cut-out edges); whether the product is preserved (shape, proportions, details, colour: say what changed); brand fit; the quality of the idea; credibility (every price, offer and claim must match the verified facts). " +
  "Contact: an ad published on a platform can be answered there (a message, a comment, a reply): do NOT fault an ad for having no phone number or link when the publishing channel carries the action. Never ask to add a phone number, address or link that is not among the real contact channels. " +
  "Facts are what you can point at in the pictures or in the given facts; anything about how people will react or what will sell is a hypothesis and goes in hypotheses.";

/**
 * 7D.5: a fix that asks for a contact the business does not have is dropped (the critic must not lead the
 * designer to invent one); the reason is kept so the round shows what was removed.
 */
export function contactGuard(j: ArtJudgement, contact: string[]): { judgement: ArtJudgement; removed: string[] } {
  const has = (re: RegExp) => contact.some((c) => re.test(c));
  const asks: [RegExp, RegExp][] = [
    // 7D.5 fix: a WhatsApp number only when a verified one exists (a channel the owner named is not a number).
    [/(whats\s?app|וואטסאפ|ווטסאפ).{0,40}(number|מספר|numero)|(number|מספר|numero).{0,40}(whats\s?app|וואטסאפ|ווטסאפ)/i, /^WhatsApp \+?\d/],
    [/^(?!.*(whats\s?app|וואטסאפ|ווטסאפ)).*(phone|telephone|call us|number|טלפון|מספר|telefono|numero)/is, /phone|טלפון|telefono/i],
    [/website|url|link|אתר|קישור|sito/i, /website|link|אתר|sito/i],
    [/address|כתובת|indirizzo/i, /address|כתובת|indirizzo/i],
  ];
  const removed: string[] = [];
  const keep = (t: string) => {
    for (const [ask, real] of asks)
      if (ask.test(t) && /add|include|show|הוסיפ|הוסף|aggiung|inser/i.test(t) && !has(real)) {
        removed.push(t);
        return false;
      }
    return true;
  };
  const topFixes = j.topFixes.filter(keep);
  const dimensions = j.dimensions.map((d) => (d.fix && !keep(d.fix) ? { ...d, fix: "" } : d));
  const ad = j.ad && !keep(j.ad.oneChange) ? { ...j.ad, oneChange: "(removed: it asked for a contact the business does not have; the publishing channel carries the action)" } : j.ad;
  return { judgement: { ...j, topFixes, dimensions, ad }, removed };
}

/**
 * 7D.7: "ready for the owner" needs the commercial answers to hold. A piece the critic itself says only restates the
 * brief, or would not stop a scroll, or has no idea of this business's own, goes back to fixing: the critic's own
 * answers decide, read by code (the verdict cannot say ready while its answers say no).
 */
export function commercialGate(j: ArtJudgement): ArtJudgement {
  const c = j.commercial;
  if (!c || j.verdict !== "ready_for_owner") return j;
  const why = [c.restatesBrief.answer === "yes" ? "it only restates the brief" : "", c.stopsScroll.answer === "no" ? "it would not stop a scroll" : "", c.ideaOwnedByBusiness.answer === "no" ? "its idea is not this business's own" : ""].filter(Boolean);
  if (!why.length) return j;
  return { ...j, verdict: "fix_first", intentGap: `${j.intentGap} [verdict moved from ready_for_owner to fix_first by the critic's own answers: ${why.join("; ")}]` };
}

/**
 * T18 (G151/G152); T20: in every mode, not behind TAMAR_GUIDANCE (owner decisions 5, item 3: the fix applies in both
 * arms of the blind test, off and apply). The critic may answer "ready_for_owner" and, in the same answer, that
 * the ad cannot be published as it is (ad.publishable false). Before, that version was delivered as ready (seen in the
 * Giada review capture). The critic's own "not publishable" decides, read by code: the verdict moves to fix_first,
 * with the reason kept, so the version can still be shown to the owner as a draft but never as ready.
 */
export const NOT_PUBLISHABLE_NOTE = "[verdict moved from ready_for_owner to fix_first: the critic itself answered that it cannot be published as it is]";
export function publishableGate(j: ArtJudgement): ArtJudgement {
  if (j.verdict !== "ready_for_owner" || j.ad?.publishable !== false) return j;
  return { ...j, verdict: "fix_first", intentGap: `${j.intentGap} ${NOT_PUBLISHABLE_NOTE}` };
}
/**
 * The verdict code acts on: the critic's verdict with the publishable gate, in every mode (T20; T18 had it under apply
 * only). ws is kept so every caller reads the verdict through one door (a later per-business rule goes here).
 */
export const effectiveJudgement = (_ws: string, j: ArtJudgement): ArtJudgement => publishableGate(j);

/** A score stands only with evidence of some substance; otherwise it is "not judged". */
export function withEvidence(j: ArtJudgement): { judgement: ArtJudgement; dropped: ArtDimension[] } {
  const dropped: ArtDimension[] = [];
  const dimensions = j.dimensions.map((d) => {
    if (d.score != null && d.evidence.trim().length < 12) {
      dropped.push(d.dimension);
      return { ...d, score: null };
    }
    return d;
  });
  return { judgement: { ...j, dimensions }, dropped };
}

/**
 * 7D.7: the design as a customer meets it: a feed post on a phone is about 390 points wide; seen from arm's length a
 * 1080 px design reads like this 390 px picture (about 300 image tokens). Kept for the record next to the critique.
 */
export const FEED_WIDTH = 390;
export async function feedPicture(data: Buffer): Promise<{ mime: "image/jpeg"; data: string }> {
  const sharp = (await import("sharp")).default;
  const b = await sharp(data).resize({ width: FEED_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  return { mime: "image/jpeg", data: b.toString("base64") };
}

export function nextRound(ws: string, subject: string) {
  const r = db().prepare("SELECT max(round) AS n FROM design_critiques WHERE workspace_id = ? AND subject = ?").get(ws, subject) as { n: number | null };
  return (r.n ?? 0) + 1;
}

/** Stores a round's technical findings even when no art critique ran (the before/after record). */
export function recordRound(ws: string, subject: string, mediaId: string, tech: TechFinding[], blind: BlindSeen | null = null, judgement: ArtJudgement | null = null) {
  // 7D.4: the critique of a picture whose round was already stored by the render is the same round
  // (7D.3 counted it twice).
  if (blind) {
    const last = db().prepare("SELECT id, round FROM design_critiques WHERE workspace_id = ? AND subject = ? AND media_id = ? AND blind IS NULL ORDER BY round DESC LIMIT 1").get(ws, subject, mediaId) as { id: string; round: number } | undefined;
    if (last) {
      db().prepare("UPDATE design_critiques SET tech = ?, blind = ?, judgement = ? WHERE id = ?").run(JSON.stringify(tech), JSON.stringify(blind), judgement && JSON.stringify(judgement), last.id);
      return { id: last.id, round: last.round };
    }
  }
  const id = `dc_${newId()}`;
  const round = nextRound(ws, subject);
  db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, ws, subject, round, mediaId, JSON.stringify(tech), blind && JSON.stringify(blind), judgement && JSON.stringify(judgement), now());
  return { id, round };
}

export function rounds(ws: string, subject: string) {
  return (db().prepare("SELECT * FROM design_critiques WHERE workspace_id = ? AND subject = ? ORDER BY round").all(ws, subject) as { id: string; round: number; media_id: string; tech: string; blind: string | null; judgement: string | null }[]).map((r) => ({
    id: r.id,
    round: r.round,
    mediaId: r.media_id,
    tech: JSON.parse(r.tech) as TechFinding[],
    blind: r.blind ? (JSON.parse(r.blind) as BlindSeen) : null,
    judgement: r.judgement ? (JSON.parse(r.judgement) as ArtJudgement) : null,
  }));
}

/**
 * 7D.4 smart critic: the paid critic runs only where it can change something.
 *  - a picture whose measured check still blocks is fixed first (the measure is free, the critic is not);
 *  - a picture already critiqued gets that critique back, no new call;
 *  - after "ready for the owner", the subject is not critiqued again: the next look is the owner's.
 * A piece is still critiqued before it goes to the owner: nothing here turns the critic off.
 */
export function critiquePolicy(ws: string, subject: string, mediaId: string, tech: TechFinding[]): { run: true } | { run: false; reason: string; cached?: ReturnType<typeof rounds>[number] } {
  // Close-out (final acceptance, he r-2f2af82c, he r-96ac6879): a block whose only question is the owner's own review
  // (the product's light or colour as shown, see ownerReviewBlock) does not keep the critic away: the art can be judged
  // while the publish block stays (the piece is still not ready until the owner decides; delivery.ts reads the block).
  if (tech.some((t) => t.severity === "block" && !ownerReviewBlock(t))) return { run: false, reason: "the measured check still blocks this picture: fix those findings and render again (free); the critic looks at the fixed round" };
  const all = rounds(ws, subject);
  const same = all.find((r) => r.mediaId === mediaId && r.blind && r.judgement);
  if (same) return { run: false, reason: "this exact picture was already critiqued: here is that critique again (no new call)", cached: same };
  // Close-out (final acceptance, he r-11877e51 turn 1): an approval is of the picture the critic saw. A later round of a
  // subject judged "ready for the owner" was refused ("show it to the owner instead"), the revision was delivered and it
  // had never been seen. A newer picture is now looked at like any fix (critique_design still holds the per-piece
  // limit); a picture identical to a judged one gets that judgement (identicalJudged, no call).
  return { run: true };
}

/**
 * Close-out: the one kind of blocking finding that is the owner's to decide rather than a fault to fix: the protected
 * product's light or colour as shown (layers.ts compose: "protected product changed (light/colour ..."). It still
 * blocks "ready"; it no longer keeps the art critic from judging the design. Structural changes, covers nobody
 * declared and every other block keep the critic away as before.
 */
export const ownerReviewBlock = (t: { check: string; detail: string; severity: string }) => t.severity === "block" && t.check === "resolution" && /protected product changed \(light\/colour/.test(t.detail);

/**
 * Close-out (final acceptance, he r-11877e51 turn 2: a caption-only change rendered the same pixels as round 1 under a new
 * picture id): a judged round of this subject whose picture file is byte-identical to this one. Its critique is this
 * picture's critique (the critic would see the same image); stored for this picture so delivery reads it. No call.
 */
export async function identicalJudged(ws: string, subject: string, mediaId: string, tech: TechFinding[]): Promise<ReturnType<typeof rounds>[number] | null> {
  const { getMedia, mediaPath } = await import("../studio");
  const fs = await import("node:fs");
  const crypto = await import("node:crypto");
  const hash = (id: string) => {
    const m = getMedia(ws, id);
    const p = m ? mediaPath(m) : "";
    return p && fs.existsSync(p) ? crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex") : null;
  };
  const mine = hash(mediaId);
  if (!mine) return null;
  const twin = rounds(ws, subject).find((r) => r.mediaId !== mediaId && r.blind && r.judgement && hash(r.mediaId) === mine);
  if (!twin) return null;
  recordRound(ws, subject, mediaId, tech, twin.blind, twin.judgement);
  return twin;
}

/** The least the two calls of one critique can cost (both, or neither runs). 7D.10: a comparison reads one picture more. */
export function critiquePairWorst(o: { brief: string; rationale: string; raw: boolean; feed?: boolean; compare?: { goals: string; measured: string } }) {
  return (
    worstCase(route("design_critic_blind").model, BLIND_SYSTEM.length + 40, o.feed === false ? 1 : 2, 2000) +
    worstCase(route("design_critic_judge").model, JUDGE_SYSTEM.length + PRO_SYSTEM.length + 3000 + o.brief.length + o.rationale.length + (o.compare ? COMPARE_SYSTEM.length + o.compare.goals.length + o.compare.measured.length : 0), (o.raw ? 2 : 1) + (o.compare ? 1 : 0), o.compare ? 4000 : 3000)
  );
}

export async function blindCritique(
  ws: string,
  input: {
    subject: string;
    mediaId: string;
    picture: Picture | null;
    brief: string;
    rationale: string;
    tech: TechFinding[];
    intent?: string[];
    previous?: { similarity: number; mediaId: string } | null;
    /** 7D.5: the professional critic's material (the blind viewer never gets it). */
    raw?: Picture | null;
    facts?: string[];
    contact?: string[];
    preservation?: string;
    /** 7D.10: the version before the fix, the fix's goals and what code measured (the blind viewer never gets it). */
    compare?: { before: Picture; beforeMediaId: string; goals: string; measured: string; flip?: boolean };
  }
): Promise<Critique> {
  if (!input.picture || !input.picture.data?.length) return { status: "not_seen", reason: "no picture was given: the critic only judges what it has seen" };
  const image = { mime: input.picture.mime, data: input.picture.data.toString("base64") };
  const feed = await feedPicture(input.picture.data).catch(() => null);
  // 7D.8: the two calls are one critique. If the money left cannot pay both at their least useful size, neither runs
  // (a blind description paid for, then a judge refused, is money spent on nothing: seen in the Harsit dry run).
  const room = headroom(ws);
  if (room) {
    const pair = critiquePairWorst({ brief: input.brief, rationale: input.rationale, raw: !!input.raw?.data?.length, feed: !!feed, compare: input.compare ? { goals: input.compare.goals, measured: input.compare.measured } : undefined });
    if (room.usd < pair) {
      console.warn(`budget: ${ws} critique: $${room.usd.toFixed(4)} left, the pair needs $${pair.toFixed(4)}`);
      throw new UserError("err.budgetLimit", undefined, 402);
    }
  }
  const blind = await generateStructured({ workspaceId: ws, feature: "design_critic_blind", schema: BlindSeen, system: BLIND_SYSTEM, prompt: withStudioAdvice(ws, "critic_blind", feed ? "Describe this design." : "Describe this design. (Only picture 1 was available: say in feed that the feed size was not shown.)"), images: feed ? [image, feed] : [image], effort: "medium", maxTokens: 4000, minTokens: 2000 });
  // The blind answer is stored before the critic is shown the brief (it cannot be rewritten by it).
  const { id, round } = recordRound(ws, input.subject, input.mediaId, input.tech, blind, null);
  const pro = !!(input.raw?.data?.length || input.facts || input.contact);
  const rawImage = input.raw?.data?.length ? { mime: input.raw.mime, data: input.raw.data.toString("base64") } : null;
  // 7D.10: the two versions in a random order (flip decides), named only A and B.
  const cmp = input.compare;
  const flip = cmp ? (cmp.flip ?? Math.random() < 0.5) : false;
  const beforeImage = cmp ? { mime: cmp.before.mime, data: cmp.before.data.toString("base64") } : null;
  const fixLabel: "A" | "B" = flip ? "A" : "B";
  const origLabel: "A" | "B" = flip ? "B" : "A";
  const pair = cmp ? (flip ? [image, beforeImage!] : [beforeImage!, image]) : [image];
  const images = rawImage ? [...pair, rawImage] : pair;
  const raw = await generateStructured({
    workspaceId: ws,
    feature: "design_critic_judge",
    // V2 run 3: the smaller schema when there is nothing to compare (the comparison is dropped below anyway).
    schema: cmp ? ArtJudgement : ArtJudgement.omit({ comparison: true }),
    system: JUDGE_SYSTEM + (pro ? PRO_SYSTEM : "") + (cmp ? COMPARE_SYSTEM : ""),
    images,
    effort: "medium",
    maxTokens: cmp ? 8000 : 6000,
    minTokens: cmp ? 4000 : 3000,
    prompt: [
      ...(cmp
        ? [
            `Pictures 1 and 2 are two versions of the same ad: picture 1 is version A, picture 2 is version B. Nothing tells you which came first; do not assume either is better. Your blind description was of version ${fixLabel}.`,
            `The ten dimensions, topFixes, verdict, ad, commercial and forOwner are about version ${fixLabel}. comparison is about both.`,
            `What the designer set out to change (goals, a claim to check, not evidence):\n${cmp.goals.slice(0, 2500)}`,
            `Measured by code on version ${fixLabel} against what the designer asked (facts):\n${cmp.measured.slice(0, 2500)}`,
          ]
        : []),
      `Your blind description:\n${JSON.stringify(blind)}`,
      `Brief:\n${input.brief.slice(0, 3000)}`,
      `Designer's rationale (a claim, not evidence):\n${input.rationale.slice(0, 2000)}`,
      `Last, forOwner: two short sentences for the business owner, in ${workspaceLocale(ws) === "it" ? "Italian" : "Hebrew"}, plain words, no design jargon: what works in this picture and the main thing still left. Promise nothing.`,
      input.intent?.length ? `Declared on purpose (judge as choices): ${input.intent.join(", ")}` : "Declared on purpose: nothing.",
      input.previous ? `Closest earlier piece of this business (measured, layout and colour): similarity ${input.previous.similarity} (1 = the same picture; above 0.85 is very close).` : "Earlier pieces of this business: none to compare.",
      input.tech.length ? `Measured technical findings (facts):\n${input.tech.map((t) => `- ${t.check}: ${t.detail}`).join("\n")}` : "Measured technical findings: none.",
      // Design toolkit (DESIGN_TOOLKIT, default off: "" filtered out): signs of AI-looking and template work, judged against intent.
      (await import("../../profession/designkit/agent")).kitCriticNote(ws),
      ...(pro
        ? [
            rawImage ? (cmp ? `Picture 3 is the owner's original photo (the raw material).` : "Picture 1 is the final ad. Picture 2 is the owner's original photo (the raw material).") : "The owner's original photo was not available: say so where it matters.",
            `The business's verified facts (the only ones an ad may state):\n${input.facts?.length ? input.facts.map((f) => `- ${f}`).join("\n") : "- none given"}`,
            `Real contact channels:\n${input.contact?.length ? input.contact.map((c) => `- ${c}`).join("\n") : "- none given"}`,
            input.preservation ? `Product preservation, measured by code:\n${input.preservation}` : "",
          ]
        : []),
      // 7D.15 K2: a changed critic is its own experiment: STUDIO_CRITIC_GUIDANCE (default off; off = "" filtered out).
      studioAdvice(ws, "critic_judge"),
      // Photography knowledge (SHOTS_KNOWLEDGE, default off: ""): the checks of the techniques the maker chose.
      (await import("../../profession/photography/agent")).shotsCriticNote(ws),
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  const checked = withEvidence(raw);
  const guarded = input.contact ? contactGuard(checked.judgement, input.contact) : { judgement: checked.judgement, removed: [] };
  if (guarded.removed.length) guarded.judgement.intentGap += ` [removed fixes that asked for a contact the business does not have: ${guarded.removed.join(" | ")}]`;
  const gated = effectiveJudgement(ws, commercialGate(guarded.judgement));
  const { judgement, dropped } = { judgement: gated, dropped: checked.dropped };
  // A comparison counts only with both versions judged (an incomplete one is kept as written, not used).
  if (!cmp) delete judgement.comparison;
  if (cmp && judgement.comparison && new Set(judgement.comparison.versions.map((v) => v.label)).size === 2) judgement.resolved = { ...judgement.comparison, originalMediaId: cmp.beforeMediaId, fixMediaId: input.mediaId, originalLabel: origLabel, fixLabel };
  db().prepare("UPDATE design_critiques SET judgement = ? WHERE id = ?").run(JSON.stringify(judgement), id);
  return { status: "critiqued", id, round, blind, judgement, dropped };
}
