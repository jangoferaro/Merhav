import { z } from "zod";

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
});
export type SiteContent = z.infer<typeof SiteContentSchema>;

export function parseSiteContent(raw: string | null | undefined): SiteContent {
  try {
    return SiteContentSchema.parse(JSON.parse(raw || "{}"));
  } catch {
    return SiteContentSchema.parse({});
  }
}
