/**
 * 7D.15 K2: the studio's principles as records of a growing knowledge system (brief step 5): for each one its source,
 * its knowledge layer, the roles and stages it reaches, its switch, when NOT to apply it, and how to check whether it
 * helps. Data only; nothing here is sent to a model. Track K1's registry can ingest these records as they are.
 *
 * How to check, without changing the critic: the frozen critic (blindCritic.ts) already answers most of the owner's
 * nine questions in its own fields. nineFromCritique reads them, in code, so arm A and arm B of a blind comparison are
 * scored by the same critic with the same questions (package README §6).
 */
import type { ArtJudgement, BlindSeen } from "../modules/design/blindCritic";

export type Layer = "shared-professional" | "industry" | "brand-language" | "owner-preference";
export type PrincipleRecord = {
  id: string;
  source: string;
  layer: Layer;
  roles: string[];
  stages: string[];
  switch: string;
  notWhen: string;
  check: string;
};

const PKG = "Prime Brains v1.0.0 policy.json (docs/agents-audit/7d15/source/prime-brains-v1)";
const SW = "PROFESSIONAL_GUIDANCE / PROFESSIONAL_GUIDANCE_STUDIO (default off)";

export const STUDIO_PRINCIPLES: PrincipleRecord[] = [
  { id: "benefit", source: PKG, layer: "shared-professional", roles: ["designer"], stages: ["plan"], switch: SW, notWhen: "the business has not said what it really provides: then the brief says unknown, never a guessed benefit", check: "blind offerSeen matches the brief's offer (critic field, both arms)" },
  { id: "proof", source: PKG, layer: "shared-professional", roles: ["designer"], stages: ["plan", "produce (no photo)"], switch: SW, notWhen: "never as a reason to add a number, review or result that is not in the verified facts", check: "every claim is in the verified facts (professional.credibility; a facts defect in comparison.material is a failure)" },
  { id: "audience", source: PKG, layer: "shared-professional", roles: ["creative", "copywriter"], stages: ["concepts"], switch: SW, notWhen: "an adaptation (price, size, text) of an existing campaign: no new concept", check: "blind audienceGuess names the brief's audience" },
  { id: "scene", source: PKG, layer: "shared-professional", roles: ["creative", "copywriter"], stages: ["concepts"], switch: SW, notWhen: "as a default look (every ad a hand holding the product): the freedom line and the critic's tooSimilar / measured similarity watch for it", check: "blind offerSeen and commercial.emotionOrDesire; measured similarity to earlier pieces does not rise" },
  { id: "presentation", source: PKG, layer: "shared-professional", roles: ["designer"], stages: ["produce", "fix"], switch: SW, notWhen: "never to alter the owner's product (product preservation is measured by code and binds)", check: "product preservation measured by code; critic MATERIAL product has no finding" },
  { id: "layout", source: PKG, layer: "shared-professional", roles: ["designer"], stages: ["produce", "fix"], switch: SW, notWhen: "not a fixed position (headline top, logo bottom): position by the design and the language (rtl/ltr)", check: "blind feed (phone size) and readingOrder; critic MATERIAL legibility has no finding" },
  { id: "visual", source: PKG, layer: "shared-professional", roles: ["designer"], stages: ["produce (no photo)"], switch: SW, notWhen: "with the owner's real photo the route is studio.art; an illustration or AI picture is never shown as a real photo", check: "critic MATERIAL product/facts: nothing made is presented as the real product" },
  { id: "distinct", source: PKG, layer: "shared-professional", roles: ["critic"], stages: ["critic_judge"], switch: "STUDIO_CRITIC_GUIDANCE (default off, a separate experiment)", notWhen: "in a blind A/B of the other agents: the critic stays the same in both arms", check: "a separate critic-vs-critic comparison on the same renders" },
  { id: "review", source: PKG, layer: "shared-professional", roles: ["critic"], stages: ["critic_blind"], switch: "STUDIO_CRITIC_GUIDANCE (default off, a separate experiment)", notWhen: "in a blind A/B of the other agents", check: "a separate critic-vs-critic comparison on the same renders" },
  { id: "nine-questions", source: "owner, 7D.15 brief step 4 ה (verbatim; Italian is our translation)", layer: "shared-professional", roles: ["creative", "copywriter", "designer"], stages: ["concepts", "produce"], switch: `${SW}; PROFESSIONAL_GUIDANCE_STUDIO_QUESTIONS=off drops them`, notWhen: "the brief (no work yet), the fix (keeps the idea), an adaptation; never as a checklist that forces a 'yes' by invention", check: "nineFromCritique on the frozen critic's answers, both arms" },
];
/** What the studio does not take from this package now, and why (also in RESULTS.md). */
export const NOT_TAKEN: { id: string; why: string }[] = [
  { id: "studio.storyboard (peak, visual)", why: "reels and films are planned in Alon's agent loop (production tools), not in the reduced pipeline: the route is mapped for K1's agent-loop selector, not wired here" },
  { id: "marketing.sensitive (respect, proof)", why: "it needs a trusted 'sensitive subject' state; the studio has none and a classifier call is not allowed. Open item" },
  { id: "marketing.headline (scene, benefit)", why: "Adi works inside the one combined concepts call; the stage takes two rules, so audience+scene by default; headline is a validated per-stage override for a test" },
];

type Q = { q: number; answer: "yes" | "partly" | "no" | "unmeasured"; from: string };
/**
 * The owner's nine questions answered from what the frozen critic already said (code only, no model). Questions the
 * critic does not answer are "unmeasured" (never guessed).
 */
export function nineFromCritique(blind: Partial<BlindSeen> | null, j: Partial<ArtJudgement> | null): Q[] {
  const c = j?.commercial;
  const yn = (x?: { answer: "yes" | "partly" | "no" }) => x?.answer ?? "unmeasured";
  const said = (s?: string) => (s && s.trim() && !/^(none|unclear|unknown|nothing|n\/a|-)$/i.test(s.trim()) ? "yes" : s === undefined ? "unmeasured" : "no");
  const material = (j?.comparison?.versions ?? []).flatMap((v) => v.material.map((m) => m.kind));
  return [
    { q: 1, answer: yn(c?.stopsScroll), from: "commercial.stopsScroll" },
    { q: 2, answer: said(blind?.audienceGuess) as Q["answer"], from: "blind.audienceGuess (compare with the brief's audience by hand)" },
    { q: 3, answer: said(blind?.offerSeen) as Q["answer"], from: "blind.offerSeen" },
    { q: 4, answer: material.includes("facts") ? "no" : "unmeasured", from: "a facts defect in comparison.material is a 'no'; otherwise read professional.credibility (the critic does not score credible proof)" },
    { q: 5, answer: "unmeasured", from: "a still is silent by nature; films are not in this pipeline" },
    { q: 6, answer: yn(c?.ideaOwnedByBusiness), from: "commercial.ideaOwnedByBusiness (and blind.businessGuess)" },
    { q: 7, answer: yn(c?.emotionOrDesire), from: "commercial.emotionOrDesire" },
    { q: 8, answer: c?.wantsToContact ? yn(c.wantsToContact) : (said(blind?.actionAsked) as Q["answer"]), from: "commercial.wantsToContact / blind.actionAsked" },
    { q: 9, answer: "unmeasured", from: "no critic field; needs a separate look at the piece without its effects" },
  ];
}

/**
 * For track K1's agent-loop selector (not wired here): the package route that fits the studio agents when they work
 * in their own chat loop (the owner talks to them, or the CEO hands them a task), chosen from server state only.
 * The reduced ad pipeline and the concept-team tool are wired by this track (studioGuidance.ts).
 */
export const AGENT_LOOP_SUGGESTION: { agent: string; when: string; route: string }[] = [
  { agent: "designer", when: "an ad job is open (ad_jobs), with the owner's photo", route: "studio.art" },
  { agent: "designer", when: "an ad job is open without a photo (made picture)", route: "studio.demo" },
  { agent: "creative", when: "a production of format reel / chat_film / word_film is being planned (productions)", route: "studio.storyboard" },
  { agent: "creative", when: "any other production being planned", route: "marketing.concept" },
  { agent: "copywriter", when: "writing a post or ad copy", route: "marketing.headline" },
];
