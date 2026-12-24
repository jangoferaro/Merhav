/**
 * THE DESIGN TOOLKIT PROFESSION CORE (phase 2 of the five-design-tools task): what the product's agents take from
 * Hallmark, Unslop, Astryx, Hairline and 21st, as judgement cards in the shared profession pattern (../core.ts).
 * One definition for both markets; the wording is native per market in locales/he.ts and locales/it.ts.
 *
 * Sources (licences checked in phase 1, /home/user/design-tools-lab/REPORT.he.md):
 *  - hallmark  Hallmark v2.0.0 (Nutlope/hallmark), MIT: the Floor, anatomy by the visitor's job, imagery, the sweep.
 *  - unslop    Unslop (heydamir/unslop) by Damir Sokolovsky, CC BY 4.0: signs of slop, the copy pass, the RTL and
 *              Hebrew rules. Adapted here, so every rendering that carries an Unslop card also carries CREDIT
 *              (locale wording files, the tool result and docs/design-toolkit/ATTRIBUTION.md).
 *  - astryx    Astryx 0.7.30 (meta/astryx), MIT: needs React 19, the product is on React 18.3, so NO component is
 *              shipped; only its principles (FormLayout, bidirectionality, EmptyState specs), in our own words.
 *  - hairline  Hairline 0.5.1 (lucasmarkes/hairline), MIT: a curated set of ready figures shipped with the page
 *              (client/src/site/hairline, licence notice kept). Agents never write figure code at run time.
 *  - 21st      21st Magic MCP / CLI: account, credits and a blocked host. Nothing of it runs or is shipped; its
 *              local `21st check` rule that matters (one type token, no inline families) is covered by Hallmark's
 *              Floor 1 in check.ts. Developer-only.
 *
 * A card fires ONLY on a verified signal computed in code (signals.ts): the task the agent's tool call names (a
 * structured enum), the request a code path is making (the page writer, the app builder, the critic), or the
 * business's structured records (booking settings, profile fields, uploaded media). Never the business name, never
 * free text, never a model call. A card is a principle with its opposite (when to use it, when to leave it): the
 * toolkit is a toolbox, not a template; combining, inventing and departing from it is allowed.
 */
import type { Core, CoreCard } from "../core";

export type KitStage = "still" | "site" | "copy" | "critique" | "admin" | "figure";
export const STAGES: readonly KitStage[] = ["still", "site", "copy", "critique", "admin", "figure"];

export const SIGNALS: Record<string, { source: string | null; stages: KitStage[] }> = {
  still: { source: "the designer's render_still path, or a design_toolkit call whose task is still (structured tool input)", stages: ["still"] },
  site: { source: "the page writer's request (site.ts generateSiteContent), or design_toolkit task site (the owner-facing CEO only)", stages: ["site"] },
  copy: { source: "design_toolkit task copy or check_copy (structured tool input), or the page writer's request", stages: ["copy"] },
  critique: { source: "design_toolkit task critique (structured tool input), or the art critic's judge request (blindCritic.ts)", stages: ["critique"] },
  admin: { source: "the app builder's request (apps.ts generateApp / reviseApp)", stages: ["admin"] },
  figure: { source: "design_toolkit task figure (the owner-facing CEO only)", stages: ["figure"] },
  booking_on: { source: "booking settings enabled (booking.getBookingSettings settings.enabled) or a booking link in the profile (profile.bookingLink)", stages: ["site"] },
  visit_info: { source: "profile.address and profile.hours both set, and no booking (booking_on false)", stages: ["site"] },
  contact_only: { source: "neither booking nor address and hours: the page's action is a contact (profile.phone or profile.email)", stages: ["site"] },
  owner_photos: { source: "the business has uploaded pictures (media.kind = 'upload') or the page has a hero or gallery picture (site_content.heroId / gallery)", stages: ["still", "site"] },
  no_photos: { source: "no uploaded picture and no page picture (the inverse of owner_photos)", stages: ["still", "site"] },
  prices: { source: "profile.services has a service with a price", stages: ["copy", "still"] },
};

export type KitCard = CoreCard & { stage: KitStage };

const C = (stage: KitStage, topic: string, signal: string, refs: string, pairs: string, domain: string, priority: number): KitCard =>
  Object.freeze({ id: `kit.${stage}.${topic}`, stage, signal, refs: refs.split(" ").filter(Boolean), pairs: pairs.split(" ").filter(Boolean), domain, priority }) as KitCard;

export const CARDS: readonly KitCard[] = Object.freeze([
  // still: the designer's own HTML/CSS stills (Tamar / Giada)
  C("still", "one_idea", "still", "hallmark:skill/build hallmark:floor/13", "one-idea|dense-on-purpose", "hallmark", 10),
  C("still", "real_thing", "owner_photos", "hallmark:imagery/1 hallmark:skill/signature", "photo-leads|photo-supports", "hallmark", 20),
  C("still", "no_photo", "no_photos", "hallmark:imagery/80 hallmark:imagery/81 unslop:signs/visuals", "type-and-material|ask-for-one-photo", "hallmark", 25),
  C("still", "surfaces", "still", "hallmark:floor/11 unslop:signs/surfaces", "one-accent|brand-gradient", "unslop", 30),
  C("still", "price_set", "prices", "hallmark:skill/signature unslop:signs/type", "price-as-hero|price-as-fact", "hallmark", 40),
  // site: the business page (the page writer's request; the CEO who runs it with the owner)
  C("site", "anatomy_book", "booking_on", "hallmark:anatomy/book", "action-early|room-first", "hallmark", 10),
  C("site", "anatomy_visit", "visit_info", "hallmark:anatomy/visit", "hours-address-first|what-is-on", "hallmark", 10),
  C("site", "anatomy_contact", "contact_only", "hallmark:anatomy/hire", "work-as-page|plain-contact", "hallmark", 10),
  C("site", "hero", "site", "hallmark:floor/12 hallmark:floor/13 hallmark:skill/build", "short-hero|long-letter", "hallmark", 20),
  C("site", "proof", "site", "hallmark:floor/8 hallmark:anatomy/every-job unslop:signs/landing", "category-proof|no-proof", "hallmark", 30),
  C("site", "photos_real", "owner_photos", "hallmark:imagery/1 hallmark:skill/build", "photo-leads|range-carries", "hallmark", 40),
  C("site", "photos_none", "no_photos", "hallmark:imagery/80 hallmark:anatomy/sample", "slot-not-stock|type-led", "hallmark", 40),
  // copy: public words (copywriter, social, ads, quality, the designer's on-image text, the page writer)
  C("copy", "plain", "copy", "unslop:signs/copy unslop:skill/copy", "say-what-it-does|owner-voice", "unslop", 10),
  C("copy", "actions", "copy", "unslop:signs/copy hallmark:anatomy/every-job", "one-action|two-actions", "unslop", 20),
  C("copy", "numbers", "prices", "unslop:signs/copy unslop:signs/type hallmark:floor/8", "verified-number|no-number", "unslop", 30),
  // critique: the CMO's and quality's look, the designer's self-check, the art critic's judge
  C("critique", "ai_signs", "critique", "unslop:signs/surfaces unslop:signs/visuals unslop:signs/icons hallmark:floor/11", "sign-is-defect|sign-is-choice", "unslop", 10),
  C("critique", "template_look", "critique", "unslop:signs/template hallmark:skill/mirror", "swap-test|category-convention", "unslop", 20),
  C("critique", "intent", "critique", "hallmark:gates/reflex-waiver", "judge-the-intent|judge-the-rule", "hallmark", 30),
  // admin: the app builder (admin screens and public forms), Astryx principles only (React 19: no components)
  C("admin", "forms", "admin", "astryx:FormLayout astryx:input-fields", "short-form|complete-record", "astryx", 10),
  C("admin", "empty", "admin", "astryx:EmptyState", "say-next-step|quiet-empty", "astryx", 20),
  C("admin", "direction", "admin", "astryx:bidirectionality unslop:rtl/direction", "logical-order|fixed-ltr-fields", "astryx", 30),
  // figure: an optional Hairline signature on the page (curated, ready figures; the CEO with the owner)
  C("figure", "signature", "figure", "hairline:README hairline:notes/accessibility hairline:notes/reduced-motion hallmark:skill/signature", "figure-fits|photo-beats-figure", "hairline", 10),
]);

export const CORE: Core = { profession: "designkit", signals: SIGNALS, cards: CARDS };

/** The licence line every rendering that adapts Unslop must carry (CC BY 4.0: credit and a link, also for adaptations). */
export const UNSLOP_CREDIT = "Adapted from Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0, https://github.com/heydamir/unslop";
export const usesUnslop = (c: { refs: readonly string[] }) => c.refs.some((r) => r.startsWith("unslop:"));
