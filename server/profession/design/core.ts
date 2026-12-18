/**
 * THE DESIGN PROFESSION CORE: one definition for every market's designer (Tamar in Hebrew, Giada in Italian).
 * Never copy this file per market. Market wording lives in locales/he.ts and locales/it.ts (native, not translated);
 * the generic pattern and its drift check are in ../core.ts.
 *
 * Integrated from the "Astra 6.3" package (designer/tamar.mjs) as reviewed by T3 (docs/agents-audit/tamar/T3/
 * cards-proposed.json) and revised in T2 (docs/agents-audit/tamar/T2/CARDS.md). The package was Hebrew-only; its
 * logic is market-neutral and lives here, its Hebrew wording is the Hebrew locale's.
 *
 * A card is one judgement for one stage of the designer's own work that fires ONLY on a verified signal computed in
 * code from structured product state (signals.ts). Nothing here is read from the business name, the owner's words
 * or any free text, and nothing here calls a model. `refs` are the package's local keys, kept for the record;
 * `sources` are the product ids they map to (sourceId), logged with every selection. PB / BB / MD keys have no
 * content in the product and are never cited.
 *
 * Stages: brief = the plan call; choose + compose = the produce call (one request); revise = the fix call;
 * handoff = no designer request exists at handoff in the reduced path (the owner message is written by code), so
 * handoff cards stay dormant there and the honest "not good enough" sentence is part of the fix step's self-look.
 */
import type { Core, CoreCard } from "../core";

export type CardStage = "brief" | "choose" | "compose" | "revise" | "handoff";

/**
 * Every signal a card may wait for, and where it comes from. `source: null` = no verified structured source exists
 * in the product today: a card keyed only to such a signal is DORMANT and can never fire, whatever a caller passes.
 */
export const SIGNALS: Record<string, { source: string | null; stages: CardStage[] }> = {
  // T17: was "stage default" (added to every request, an adaptation included); now the job's kind.
  new_work: { source: "the ad job's kind is new (ad_jobs.kind; start_ad_job kind, default new); the reduced path's plan step, before its kind is decided, counts as new", stages: ["brief", "choose", "compose"] },
  no_photo: { source: "the ad job has no owner photo (runPipeline mediaId empty)", stages: ["brief", "choose", "compose"] },
  owner_photo: { source: "the ad job has an owner photo asset (use_photo returned an asset id)", stages: ["compose"] },
  photo_weak: { source: "inspectPhoto (the free measurement behind assess_photo) gives a weak or bad verdict on sharpness, exposure, colour cast or noise", stages: ["compose"] },
  similar_routes: { source: "code: the concept team's call was refused in this job (ConceptEvent outcome failed) or the saved concepts collapse in the style-word test (judgment.styleWordTest)", stages: ["choose"] },
  price_fact: { source: "business details: a service with a price (profile.services[].price)", stages: ["compose"] },
  many_prices: { source: "business details: three or more services with a price", stages: ["compose"] },
  vertical_format: { source: "delivery.format is story or reel_frame", stages: ["compose"] },
  first_piece: { source: "no earlier critiqued piece of this business (design_critiques has no other subject)", stages: ["compose"] },
  series: { source: "earlier critiqued pieces of this business exist (design_critiques, another subject)", stages: ["compose"] },
  brand_language: { source: "the business has a stored visual language (visualLanguageText non-empty)", stages: ["compose"] },
  price_only: { source: "job.kind adapt AND the only difference from the previous job's verified facts is a price (code diff)", stages: ["compose"] },
  tech_block: { source: "techCheck finding with severity block on the last round", stages: ["revise"] },
  material: { source: "a MATERIAL defect in the critic's comparison, a techCheck offer finding, or a failed product-preservation check", stages: ["revise"] },
  typography: { source: "techCheck finding on text (legibility, rtl, spacing, overflow) on the last round", stages: ["revise"] },
  not_owned: { source: "critic commercial.ideaOwnedByBusiness.answer == no", stages: ["revise"] },
  restates: { source: "critic commercial.restatesBrief.answer == yes", stages: ["revise"] },
  no_stop: { source: "critic commercial.stopsScroll.answer == no, or the measured blur test does not keep her intended order", stages: ["revise"] },
  compare: { source: "a fix round exists and the critic returned a comparison", stages: ["revise"] },
  // Dormant: the package's signals with no verified source (T3 PACKAGE-REVIEW §3). Never inferred from names or text.
  missing_proof: { source: null, stages: ["brief"] },
  unclear_offer: { source: null, stages: ["brief"] },
  service: { source: null, stages: ["brief"] },
  handmade: { source: null, stages: ["choose"] },
  privacy: { source: null, stages: ["choose"] },
  intangible: { source: null, stages: ["choose"] },
  reveal: { source: null, stages: ["choose"] },
  old_label: { source: null, stages: ["compose"] },
  not_ready: { source: null, stages: ["handoff"] },
};
export const VERIFIED = new Set(Object.entries(SIGNALS).filter(([, v]) => v.source).map(([k]) => k));

export type Card = CoreCard & { stage: CardStage };

const C = (stage: CardStage, signal: string, refs: string, pairs: string, domain: string, priority: number, dormant?: string, foldInto?: string[]): Card =>
  Object.freeze({ id: `design.${stage}.${signal}`, stage, signal, refs: refs.split(" ").filter(Boolean), pairs: pairs.split(" ").filter(Boolean), domain, priority, ...(dormant ? { dormant } : {}), ...(foldInto ? { foldInto: Object.freeze([...foldInto]) } : {}) }) as Card;

export const CARDS: readonly Card[] = Object.freeze([
  // brief: Tamar's plan call
  C("brief", "no_photo", "R30 R23", "P9", "benefit", 10),
  C("brief", "new_work", "M001 R22", "P2", "creative", 90),
  // choose: the first half of her produce call (weighing the team's concepts)
  C("choose", "similar_routes", "C007 M038", "P4", "creative", 10),
  C("choose", "no_photo", "M042 C009", "P9", "creative", 30),
  C("choose", "new_work", "C007 M047", "P2 P6", "creative", 80),
  // compose: the second half of her produce call (the layer document)
  C("compose", "price_only", "M026 R08", "", "revise", 5),
  C("compose", "photo_weak", "M023 R28", "P1", "photography", 20),
  C("compose", "many_prices", "R29 M026", "P5", "composition", 25),
  C("compose", "price_fact", "R08 M026", "P10", "typography", 40),
  C("compose", "no_photo", "RD13 R21", "P10 P12", "emotion", 45),
  C("compose", "owner_photo", "R28 M023", "P1", "photography", 50),
  C("compose", "vertical_format", "R29 M044", "P14", "composition", 55),
  C("compose", "first_piece", "M032 R26", "P7", "branding", 60),
  C("compose", "series", "RD09 M034", "P8", "branding", 65),
  // T17: 70 -> 58. Compose always carries a photo card (45/50) and a history card (first_piece 60 / series 65): at
  // 70 the stored brand language could never be sent under the cap of two. A verified, owner-stored rule set ranks
  // above the generic history reminder; it still yields to prices and to a weak photo.
  C("compose", "brand_language", "R28 M034", "", "color", 58),
  // T21 (owner decisions 5, item 4; T17 G225): at 85 this card could never be sent next to the photo card and the
  // history card under the cap of two. Folded, not promoted: its reading-order line now rides on the history card
  // that every new job's compose request carries (first_piece or series: where the name sits in the reading order),
  // and ONLY when new_work holds (an adaptation never gets it). The cap of two is unchanged.
  C("compose", "new_work", "R29 D167", "P6 P11", "composition", 85, undefined, ["design.compose.first_piece", "design.compose.series"]),
  // revise: her fix call, after the measured check and the critic
  C("revise", "material", "R23 R28", "P15", "critique", 5),
  C("revise", "tech_block", "M044 C006", "P11", "technical", 10),
  C("revise", "restates", "C002 R31", "P15", "creative", 20),
  C("revise", "not_owned", "C001 M032", "P2 P15", "branding", 25),
  C("revise", "no_stop", "M018 D167", "P4 P12", "visual_psychology", 30),
  C("revise", "typography", "C006 M044", "P13 P14", "typography", 35),
  C("revise", "compare", "M048 R32", "P15", "critique", 40),
  // handoff: no designer request at handoff in the reduced path; the sentence lives in the fix step's self-look.
  C("handoff", "not_ready", "R06 C010", "P15", "critique", 50, "no designer request at handoff in the reduced path; the same sentence is asked in the fix step's self-look (owner_sentence)"),
  // The package's cards whose signal has no verified source, kept dormant (never sent) with T3's reason.
  C("brief", "missing_proof", "M022 M024 C003 R23", "", "benefit", 99, "no verified signal: would need a claim-versus-asset analysis of free text"),
  C("choose", "handmade", "M042 D101 RD13 R26", "", "creative", 99, "no verified signal (no craft flag in the profile) and the learning sketch turned into a rule: dropped as a template risk"),
  C("choose", "privacy", "D081 D088 D167 R30", "", "creative", 99, "no verified signal, and it prescribes one composition (the other learning sketch): dropped"),
  C("choose", "intangible", "D079 D080 R23", "", "benefit", 99, "no verified signal (no product-versus-service field)"),
  C("choose", "reveal", "M042 C005", "", "creative", 99, "an idea property, not product state; its logic is kept as judgement pair P3"),
  C("compose", "old_label", "M023 M024 C003 R25", "", "photography", 99, "no detector of text inside the owner's photo; covering a label can alter the product"),
]);

/** Product ids of the package's local keys. PB / BB / MD have no content in the product: null. */
const LAB_FILE: Record<string, string> = { M: "methods", D: "devices", H: "hooks", T: "drills", C: "critique", S: "sources" };
const PB_ORDER = ["answer", "listen", "recommend", "freedom", "close", "status", "objection", "quote", "value", "scope", "terms", "fit", "outreach", "follow", "action", "updates", "care", "boundaries", "voice", "audience", "scene", "benefit", "proof", "friction", "reason", "distinct", "frame", "presentation", "layout", "visual", "peak", "review", "position", "launch", "diagnose", "collaborate", "respect"];
const RD_ORDER = ["draw", "pour", "misread", "missing", "rejects", "native", "tokens", "coo", "family", "symphony", "lobby", "frank", "etched", "coqui", "rice", "volvo", "animatic", "kit"];
export function sourceId(key: string): string | null {
  let m = /^RD(\d{2})$/.exec(key);
  if (m) return RD_ORDER[Number(m[1]) - 1] ? `refbank:${RD_ORDER[Number(m[1]) - 1]}` : null;
  m = /^R(\d{2})$/.exec(key);
  if (m) return PB_ORDER[Number(m[1]) - 1] ? `prime-brains-v1:${PB_ORDER[Number(m[1]) - 1]}` : null;
  m = /^([MDHTCS])(\d{3})$/.exec(key);
  if (m) return `lab:${LAB_FILE[m[1]]}/${key}`;
  return null;
}
/** The Prime Brains rule ids a card cites (to avoid sending a card next to the same rule in one request). */
export const pbIdsOf = (c: { refs: string[] }) => c.refs.map(sourceId).filter((s): s is string => !!s && s.startsWith("prime-brains-v1:")).map((s) => s.slice("prime-brains-v1:".length));
export const sourcesOf = (c: { refs: string[] }) => c.refs.map(sourceId).filter((s): s is string => !!s);

export const CORE: Core = { profession: "design", signals: SIGNALS, cards: CARDS };
