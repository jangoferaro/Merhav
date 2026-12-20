import { z } from "zod";
import { HAIRLINE_FIGURES } from "./hairline";

/** Icons a benefit on the business page can carry (drawn by the page, chosen by the AI or the owner). */
export const SITE_ICONS = ["sparkles", "heart", "star", "clock", "shield", "users", "leaf", "award", "smile", "zap", "map", "phone", "home", "wrench", "camera", "coffee"] as const;
export type SiteIcon = (typeof SITE_ICONS)[number];

const s = (max: number) => z.string().max(max).default("");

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
