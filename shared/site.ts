import { z } from "zod";
import { HAIRLINE_FIGURES } from "./hairline";

/** Icons a benefit on the business page can carry (drawn by the page, chosen by the AI or the owner). */
export const SITE_ICONS = ["sparkles", "heart", "star", "clock", "shield", "users", "leaf", "award", "smile", "zap", "map", "phone", "home", "wrench", "camera", "coffee"] as const;
export type SiteIcon = (typeof SITE_ICONS)[number];

const s = (max: number) => z.string().max(max).default("");

/**
 * How a page is built, beyond its colours and letters:
 * "sign": the opening is one field of the business's colour, its line set as large as a shop sign, prices as big tiles;
 * "days": what happens and when leads, as wide colour bands; "split": the business stays in a coloured column at the
 * side while the price list and the rest pass by; "letter": the owner's own words open the page, like a letter.
 */
export const SITE_LAYOUTS = ["sign", "days", "split", "letter"] as const;
export type SiteLayout = (typeof SITE_LAYOUTS)[number];
/** How the page is cut (corners), and which part follows the opening. */
export const SITE_SHAPES = ["sharp", "soft", "round"] as const;
export const SITE_NEXT = ["story", "reasons", "steps"] as const;
/** A band drawn from the business's own world, in its colours (client/src/site/Band.tsx); none when nothing fits. */
export const SITE_BANDS = ["none", "keys", "bars", "pole", "comb", "awning", "pasta", "scallops", "waves", "cloth", "tiles", "suns", "stitch", "ruler", "leaves", "bricks", "road", "bubbles", "arches", "bunting", "windows", "film", "spines", "peaks", "fence", "herringbone"] as const;
export type SiteBand = (typeof SITE_BANDS)[number];

/**
 * The words and pictures of the business's landing page. Facts (services, prices, hours, contact,
 * FAQ) always come live from the profile; this is the marketing layer on top of them.
 */
export const SiteContentSchema = z.object({
  headline: s(120),
  sub: s(300),
  ctaLabel: s(40),
  benefits: z.array(z.object({ icon: z.enum(SITE_ICONS).catch("sparkles"), title: s(80), text: s(300) })).max(6).default([]),
  storyTitle: s(120),
  story: s(1500),
  steps: z.array(z.object({ title: s(80), text: s(240) })).max(4).default([]),
  closingTitle: s(120),
  closingText: s(300),
  heroId: s(64),
  gallery: z.array(z.string().max(64)).max(12).default([]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal("")).default(""),
  theme: z.enum(["light", "dark"]).catch("light").default("light"),
  /**
   * The page's design: "editorial" (quiet, serif, airy: clinics, therapists, cosmetics, professionals),
   * "bold" (huge condensed type, high contrast: fitness, studios, trades), "warm" (natural tones, big
   * photos, a story: B&Bs, cafés, salons, food). "" lets the page pick from the business.
   */
  style: z.enum(["editorial", "bold", "warm", "minimal", "luxury", "modern", "playful", "soft", "heritage", "literary", "poster", "handmade", "tech", ""]).catch("").default(""),
  /** Who runs the place, shown next to the story. */
  ownerName: s(80),
  ownerRole: s(80),
  /** What customers said, in their words: entered by the owner, never written by the AI. */
  testimonials: z.array(z.object({ quote: s(600), name: s(80), detail: s(80) })).max(6).default([]),
  /**
   * The owner's own answers, in their words, so the page sounds like them and not like any business of
   * the kind: how it started, what customers keep saying, what they do differently, a detail only they have.
   */
  brief: z.object({ story: s(1000), praise: s(600), different: s(600), detail: s(600) }).default({ story: "", praise: "", different: "", detail: "" }),
  /**
   * Design toolkit (DESIGN_TOOLKIT, default off): an optional ready Hairline figure as the page's signature, set by
   * the CEO after the owner's yes. Absent unless set (no default), so a page without one is stored exactly as before.
   */
  figure: z.enum(HAIRLINE_FIGURES).optional().catch(undefined),
  /**
   * The page as our designer laid it out for this one business (modules/siteDesign.ts): how it is built, which of its
   * colours fills the opening, and the WhatsApp message a visitor sends from it. Absent unless set (no default), so
   * every page made before keeps its look and is stored exactly as before.
   */
  design: z
    .object({
      layout: z.enum(SITE_LAYOUTS),
      field: z.enum(["primary", "accent", "ink"]).catch("primary"),
      shape: z.enum(SITE_SHAPES).catch("soft"),
      next: z.enum(SITE_NEXT).catch("story"),
      band: z.enum(SITE_BANDS).catch("none").default("none"),
      /** What the main button sends, ready to go. */
      hello: s(160),
      /** The same about one service: holds {service}. */
      message: s(200),
      /** One more thing worth knowing up front, and how it is added: holds {answer}. */
      question: s(60),
      answer: s(100),
      why: s(240),
    })
    .optional()
    .catch(undefined),
});
export type SiteContent = z.infer<typeof SiteContentSchema>;

export function parseSiteContent(raw: string | null | undefined): SiteContent {
  try {
    return SiteContentSchema.parse(JSON.parse(raw || "{}"));
  } catch {
    return SiteContentSchema.parse({});
  }
}

export const SITE_STYLES = ["editorial", "bold", "warm", "minimal", "luxury", "modern", "playful", "soft", "heritage", "literary", "poster", "handmade", "tech"] as const;
/** Every design is built on one of three page rhythms; its own type, paper and ink make it distinct. */
export const STYLE_BASE: Record<(typeof SITE_STYLES)[number], "editorial" | "bold" | "warm"> = {
  editorial: "editorial", bold: "bold", warm: "warm",
  minimal: "editorial", luxury: "editorial", heritage: "editorial", literary: "editorial", tech: "editorial",
  modern: "bold", poster: "bold",
  playful: "warm", soft: "warm", handmade: "warm",
};
export type SiteStyle = (typeof SITE_STYLES)[number];

export type SiteDesign = NonNullable<SiteContent["design"]>;

/** The message a visitor sends, about a service and with their answer when they gave one. */
export function siteMessage(d: Pick<SiteDesign, "hello" | "message" | "answer">, service = "", answer = "") {
  const base = service && d.message.includes("{service}") ? d.message.replace("{service}", () => service) : d.hello;
  const more = answer.trim() && d.answer.includes("{answer}") ? d.answer.replace("{answer}", () => answer.trim()) : "";
  return [base.trim(), more.trim()].filter(Boolean).join(" ");
}
