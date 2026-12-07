import crypto from "node:crypto";
import { db } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { assertFeature, workspacePlan } from "../plans";
import { parseProfile, safeLink } from "../../shared/profile";
import { workspaceLocale } from "../locale";
import { getBookingSettings } from "./booking";
import { parseDuration } from "../../shared/booking";
import { publicPrivacy } from "../privacy";
import { z } from "zod";
import { writeContent } from "../writing";
import { languageName } from "../../shared/locale";
import { SITE_ICONS, SiteContentSchema, parseSiteContent, type SiteContent } from "../../shared/site";
import { logActivity } from "../db";
import { wsText } from "../locale";
import { createImageFromScratch, getMedia } from "./studio";
import { imageGenReady } from "./studio/imagegen";

type SiteRow = { id: string; name: string; site_slug: string | null; site_enabled: number; custom_domain: string | null };

const slugFrom = (name: string) =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "biz"
  }-${crypto.randomBytes(3).toString("hex")}`;

export function getSiteSettings(workspaceId: string) {
  let w = db().prepare("SELECT id, name, site_slug, site_enabled, custom_domain FROM workspaces WHERE id = ?").get(workspaceId) as SiteRow;
  if (!w.site_slug) {
    db().prepare("UPDATE workspaces SET site_slug = ? WHERE id = ?").run(slugFrom(w.name), workspaceId);
    w = db().prepare("SELECT id, name, site_slug, site_enabled, custom_domain FROM workspaces WHERE id = ?").get(workspaceId) as SiteRow;
  }
  return { slug: w.site_slug!, enabled: !!w.site_enabled, customDomain: w.custom_domain ?? "" };
}

const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * The platform's own addresses can never be a business's "own domain": claiming one would put that
 * business's page in front of every user of the platform.
 */
export function isPlatformHost(host: string) {
  const h = host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  let own = "";
  try {
    own = ENV.publicUrl ? new URL(ENV.publicUrl).hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    own = "";
  }
  const platform = ["beesness.ai", "aiuto.it", own].filter(Boolean);
  return platform.some((p) => h === p || h.endsWith(`.${p}`)) || /(^|\.)(railway\.app|localhost)$/.test(h);
}

export function saveSiteSettings(workspaceId: string, input: { enabled: boolean; slug?: string; customDomain?: string }) {
  const cur = getSiteSettings(workspaceId);
  const slug = (input.slug ?? cur.slug).toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug)) throw new UserError("err.siteSlug");
  const domain = (input.customDomain ?? cur.customDomain).toLowerCase().trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (domain && (!DOMAIN_RE.test(domain) || isPlatformHost(domain))) throw new UserError("err.siteDomain");
  if (domain && domain !== cur.customDomain) assertFeature(workspaceId, "customDomain");
  try {
    db()
      .prepare("UPDATE workspaces SET site_enabled = ?, site_slug = ?, custom_domain = ? WHERE id = ?")
      .run(input.enabled ? 1 : 0, slug, domain || null, workspaceId);
  } catch {
    throw new UserError("err.siteTaken", undefined, 409);
  }
  return getSiteSettings(workspaceId);
}

export function workspaceBySite(slug: string): string | null {
  const w = db().prepare("SELECT id FROM workspaces WHERE site_slug = ? AND site_enabled = 1").get(slug.toLowerCase()) as { id: string } | undefined;
  return w?.id ?? null;
}

/** The business whose own domain this host is (www. or not). */
export function siteForHost(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (isPlatformHost(h)) return null;
  const w = db()
    .prepare("SELECT site_slug FROM workspaces WHERE site_enabled = 1 AND (custom_domain = ? OR 'www.' || custom_domain = ?)")
    .get(h, h) as { site_slug: string } | undefined;
  return w?.site_slug ?? null;
}

/** Everything the public page shows, from the profile and the workspace settings. */
export function publicSite(workspaceId: string) {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as {
    name: string;
    business_description: string;
    profile: string;
  };
  const p = parseProfile(w.profile);
  const booking = getBookingSettings(workspaceId);
  const widget = db()
    .prepare("SELECT public_token FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY (role = 'manager') DESC, created_at LIMIT 1")
    .get(workspaceId) as { public_token: string } | undefined;
  const forms = db().prepare("SELECT slug FROM apps WHERE workspace_id = ? AND published = 1 ORDER BY updated_at DESC LIMIT 1").get(workspaceId) as
    | { slug: string }
    | undefined;
  const content = getSiteContent(workspaceId);
  const slug = getSiteSettings(workspaceId).slug;
  const img = (id: string) => `/api/public/site/${slug}/media/${id}`;
  return {
    content: { ...content, heroUrl: content.heroId ? img(content.heroId) : null, galleryUrls: content.gallery.map(img) },
    business: w.name,
    locale: workspaceLocale(workspaceId),
    about: w.business_description.replace(/\[[^\]]*\]/g, "").trim(),
    // A duration shows only when the owner wrote one (not the default appointment length).
    services: p.services.filter((s) => s.name.trim()).map((s) => ({ name: s.name, price: s.price, minutes: s.duration ? parseDuration(s.duration, 0) : 0 })),
    hours: p.hours,
    address: p.address,
    serviceArea: p.serviceArea,
    phone: p.phone,
    email: p.email,
    website: safeLink(p.website),
    reviewLink: safeLink(p.reviewLink),
    faq: p.faq.filter((f) => f.q.trim() && f.a.trim()),
    bookingPath: booking.settings.enabled ? `/b/${booking.publicToken}` : null,
    externalBooking: safeLink(p.bookingLink) || null,
    contactFormPath: forms ? `/a/${forms.slug}` : null,
    widgetToken: widget?.public_token ?? null,
    branding: !workspacePlan(workspaceId).limits.removeBranding,
    privacy: publicPrivacy(workspaceId, widget ? `/privacy/w/${widget.public_token}` : forms ? `/privacy/a/${forms.slug}` : `/privacy/b/${booking.publicToken}`),
  };
}

// ---- The landing page's words and pictures ----------------------------------------------

export function getSiteContent(workspaceId: string): SiteContent {
  const w = db().prepare("SELECT site_content FROM workspaces WHERE id = ?").get(workspaceId) as { site_content: string };
  return parseSiteContent(w.site_content);
}

/** Only the business's own images can appear on its page. */
const isImage = (workspaceId: string, id: string) => {
  const m = id ? getMedia(workspaceId, id) : null;
  return !!m && m.mime.startsWith("image/");
};

export function saveSiteContent(workspaceId: string, input: unknown) {
  const c = SiteContentSchema.parse(input);
  if (c.heroId && !isImage(workspaceId, c.heroId)) c.heroId = "";
  c.gallery = [...new Set(c.gallery)].filter((id) => isImage(workspaceId, id));
  db().prepare("UPDATE workspaces SET site_content = ? WHERE id = ?").run(JSON.stringify(c), workspaceId);
  return c;
}

const WrittenPage = z.object({
  headline: z.string().describe("hero headline: the main promise to the customer, 3-8 words, specific to this business, not its name"),
  sub: z.string().describe("one or two sentences under the headline: who it is for and what they get"),
  ctaLabel: z.string().describe("main button text, 2-3 words (e.g. book a visit)"),
  benefits: z
    .array(z.object({ icon: z.enum(SITE_ICONS), title: z.string(), text: z.string() }))
    .describe("3 or 4 reasons to choose this business, each a short title and one sentence; only from the information given"),
  storyTitle: z.string().describe("title of a short 'about us' section"),
  story: z.string().describe("2-4 sentences in the first person plural, warm and human, only from the information given"),
  steps: z.array(z.object({ title: z.string(), text: z.string() })).describe("3 simple steps from first contact to the result (e.g. book, arrive, enjoy)"),
  closingTitle: z.string().describe("closing call to action title"),
  closingText: z.string().describe("one sentence that removes doubt before booking or contacting"),
  style: z
    .enum(["editorial", "bold", "warm"])
    .describe('the page design that suits this business: "editorial" quiet and elegant (clinics, therapists, cosmetics, lawyers, accountants, coaches), "bold" energetic, huge type (fitness, martial arts, dance, trades, garages, barbers), "warm" natural and homely (B&Bs, cafés, bakeries, hair and beauty salons, food, crafts)'),
  heroPrompt: z.string().describe("in English: one wide photo for the top of the page, written like a brief to a documentary photographer: a real, candid moment in this place (not posed, not glossy, no perfect models), natural available light, real textures and small imperfections, muted true-to-life colours, shot on a 35mm camera, fitting the business and its country. No text, no logos."),
  galleryPrompts: z.array(z.string()).describe("in English: 3 briefs for different documentary-style photos (the place itself, hands doing the work up close, a quiet detail or still life), candid and unposed, natural light, real textures, muted true-to-life colours. No text, no logos."),
});

/**
 * Writes the landing page from the business profile and, when an image model is connected,
 * draws the hero photo and three gallery photos from nothing. Photos the owner already chose stay.
 */
export async function generateSiteContent(workspaceId: string, opts: { images: boolean }) {
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const page = await writeContent({
    workspaceId,
    feature: "site",
    schema: WrittenPage,
    maxEmoji: 0,
    textOf: (x) => [x.headline, x.sub, x.ctaLabel, x.storyTitle, x.story, x.closingTitle, x.closingText, ...x.benefits.flatMap((b) => [b.title, b.text]), ...x.steps.flatMap((s) => [s.title, s.text])].join("\n"),
    system: `You are a senior conversion copywriter writing the landing page of a small local business. Write in ${languageName(locale)}, natural and native, in the business's tone. Be concrete and specific to this business. Never invent facts, numbers, awards, years of experience, reviews or testimonials that are not in the information. No clichés ("best in town", "quality and professionalism").`,
    prompt: `Business: ${w.name}\n${w.business_description}\nServices: ${p.services.map((s) => `${s.name} ${s.price} ${s.notes}`).join("; ")}\nArea: ${p.address || p.serviceArea}\nNever promise: ${p.neverPromise}\nTone: ${p.tone} ${p.toneNotes}`,
  });
  const cur = getSiteContent(workspaceId);
  // A design the owner chose stays; otherwise the one that fits the business.
  const next: SiteContent = { ...cur, ...page, style: cur.style || page.style };
  if (opts.images && imageGenReady()) {
    const jobs: Promise<unknown>[] = [];
    if (!cur.heroId) jobs.push(createImageFromScratch(workspaceId, page.heroPrompt, "landscape").then((m) => (next.heroId = m.id)));
    if (cur.gallery.length === 0)
      jobs.push(
        Promise.allSettled(page.galleryPrompts.slice(0, 3).map((g) => createImageFromScratch(workspaceId, g, "square"))).then((r) => {
          next.gallery = r.flatMap((x) => (x.status === "fulfilled" ? [x.value.id] : []));
        })
      );
    await Promise.allSettled(jobs);
  }
  const saved = saveSiteContent(workspaceId, next);
  logActivity(workspaceId, "site", wsText(workspaceId, "activity.siteWritten"), {});
  return saved;
}
