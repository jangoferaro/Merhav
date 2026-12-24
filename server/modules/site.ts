import { publicBrand } from "./brandkit";
import crypto from "node:crypto";
import { db, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { assertFeature, workspacePlan } from "../plans";
import { parseProfile, safeLink } from "../../shared/profile";
import { workspaceLocale } from "../locale";
import { getBookingSettings } from "./booking";
import { parseDuration } from "../../shared/booking";
import { publicPrivacy, publicVat } from "../privacy";
import { z } from "zod";
import { writeContent } from "../writing";
import { generateStructured } from "../llm";
import { asLocale, languageName } from "../../shared/locale";
import { styleFor } from "../../shared/style";
import { SITE_ICONS, SiteContentSchema, parseSiteContent, type SiteContent } from "../../shared/site";
import { logActivity } from "../db";
import { wsText } from "../locale";
import { createImageFromScratch, getMedia } from "./studio";
import { imageGenReady } from "./studio/imagegen";
import { kitMarket } from "../profession/designkit/mode";

type SiteRow = { id: string; name: string; site_slug: string | null; site_enabled: number; custom_domain: string | null };

const slugFrom = (name: string) =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "biz"
  }-${crypto.randomBytes(3).toString("hex")}`;

import { languageAllowance, siteLanguages, siteTranslation } from "./siteLanguages";
import { callbackReady } from "./leadCallback";
import { videoAgentReady } from "./videoAgent";
import { SITE_LANGS, type SiteLang } from "../../shared/siteLangs";
import { frontDeskOf } from "../upgrades/frontDesk";
import { givenLine } from "./given";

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
  const platform = ["beesness.ai", "aigenti.it", own].filter(Boolean);
  return platform.some((p) => h === p || h.endsWith(`.${p}`)) || /(^|\.)(railway\.app|localhost)$/.test(h);
}

export function saveSiteSettings(workspaceId: string, input: { enabled: boolean; slug?: string; customDomain?: string }) {
  // Not from the settings form: a domain comes only through modules/domains.ts (owner, attached).
  const cur = getSiteSettings(workspaceId);
  const slug = (input.slug ?? cur.slug).toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug)) throw new UserError("err.siteSlug");
  const domain = (input.customDomain ?? cur.customDomain).toLowerCase().trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (domain && (!DOMAIN_RE.test(domain) || isPlatformHost(domain))) throw new UserError("err.siteDomain");
  if (domain && domain !== cur.customDomain) assertFeature(workspaceId, "customDomain");
  if (slug !== cur.slug && (siteAt(slug)?.id ?? workspaceId) !== workspaceId) throw new UserError("err.siteTaken", undefined, 409);
  try {
    db()
      .prepare("UPDATE workspaces SET site_enabled = ?, site_slug = ?, custom_domain = ? WHERE id = ?")
      .run(input.enabled ? 1 : 0, slug, domain || null, workspaceId);
  } catch {
    throw new UserError("err.siteTaken", undefined, 409);
  }
  if (slug !== cur.slug) {
    db().prepare("DELETE FROM site_old_slugs WHERE slug = ?").run(slug);
    db().prepare("INSERT OR REPLACE INTO site_old_slugs (slug, workspace_id, created_at) VALUES (?,?,?)").run(cur.slug, workspaceId, now());
    // Nobody gave out more than the last ten.
    db().prepare("DELETE FROM site_old_slugs WHERE workspace_id = ? AND slug NOT IN (SELECT slug FROM site_old_slugs WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 10)").run(workspaceId, workspaceId);
  }
  return getSiteSettings(workspaceId);
}

/** The business whose page has this address, or had it before. */
export function siteAt(slug: string): { id: string; enabled: boolean } | null {
  const s = slug.toLowerCase();
  const w = (db().prepare("SELECT id, site_enabled AS e FROM workspaces WHERE site_slug = ?").get(s) ??
    db().prepare("SELECT w.id, w.site_enabled AS e FROM site_old_slugs o JOIN workspaces w ON w.id = o.workspace_id WHERE o.slug = ?").get(s)) as { id: string; e: number } | undefined;
  return w ? { id: w.id, enabled: !!w.e } : null;
}

export function workspaceBySite(slug: string): string | null {
  const w = siteAt(slug);
  return w?.enabled ? w.id : null;
}

/** The business whose own domain this host is (www. or not). */
export function siteForHost(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (isPlatformHost(h)) return null;
  const w = db()
    // Only once the domain is proven ours to serve (live): a claim still pending shows nothing.
    .prepare(
      "SELECT site_slug FROM workspaces w WHERE site_enabled = 1 AND (custom_domain = ? OR 'www.' || custom_domain = ?) AND NOT EXISTS (SELECT 1 FROM site_domains d WHERE d.workspace_id = w.id AND d.status <> 'live')"
    )
    .get(h, h) as { site_slug: string } | undefined;
  return w?.site_slug ?? null;
}

/** Everything the public page shows, from the profile and the workspace settings. */
export function publicSite(workspaceId: string, lang = "") {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as {
    name: string;
    business_description: string;
    profile: string;
  };
  const p = parseProfile(w.profile);
  const booking = getBookingSettings(workspaceId);
  const widget = frontDeskOf(workspaceId);
  const forms = db().prepare("SELECT slug FROM apps WHERE workspace_id = ? AND published = 1 ORDER BY updated_at DESC LIMIT 1").get(workspaceId) as
    | { slug: string }
    | undefined;
  const content = getSiteContent(workspaceId);
  // Design toolkit off: a stored signature figure is not shown, so the page reads exactly as before.
  if (content.figure && !kitMarket(workspaceId)) delete content.figure;
  const slug = getSiteSettings(workspaceId).slug;
  const img = (id: string) => `/api/public/site/${slug}/media/${id}`;
  const tr = lang ? siteTranslation(workspaceId, lang) : null;
  const base = workspaceLocale(workspaceId);
  const offered = siteLanguages(workspaceId).filter((l) => languageAllowance(workspaceId) > 0);
  const services = p.services.filter((s) => s.name.trim());
  const out = {
    // The designer's own reason for the page is not part of it.
    content: { ...content, ...(content.design ? { design: { ...content.design, why: "" } } : {}), heroUrl: content.heroId ? img(content.heroId) : null, galleryUrls: content.gallery.map(img) },
    brand: publicBrand(workspaceId, slug, !!content.design),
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
    vat: publicVat(workspaceId),
    // The languages the page can be read in (the "languages" add-on), and the one shown now.
    languages: offered.length ? [{ code: base as string, label: SITE_LANGS[base as SiteLang]?.label ?? base }, ...offered.map((l) => ({ code: l as string, label: SITE_LANGS[l].label }))] : [],
    // The visitor can ask to be called back now (the "leadCallback" add-on).
    callback: callbackReady(workspaceId),
    // A live video call with the assistant (the "videoAgent" add-on).
    video: videoAgentReady(workspaceId),
    lang: base as string,
    dir: null as "rtl" | "ltr" | null,
    chrome: null as Record<string, string> | null,
  };
  if (!tr) return out;
  const c = out.content;
  return {
    ...out,
    lang: tr.lang,
    dir: tr.dir,
    chrome: Object.fromEntries(tr.chrome.map((x) => [x.key, x.text])),
    about: tr.about || out.about,
    hours: tr.hours || out.hours,
    serviceArea: tr.serviceArea || out.serviceArea,
    services: out.services.map((s, i) => (services[i] && tr.services[i] ? { ...s, name: tr.services[i].name || s.name, price: tr.services[i].price || s.price } : s)),
    faq: tr.faq.length === out.faq.length ? tr.faq : out.faq,
    content: {
      ...c,
      headline: tr.headline || c.headline,
      sub: tr.sub || c.sub,
      ctaLabel: tr.ctaLabel || c.ctaLabel,
      benefits: c.benefits.map((b, i) => ({ ...b, title: tr.benefits[i]?.title || b.title, text: tr.benefits[i]?.text || b.text })),
      storyTitle: tr.storyTitle || c.storyTitle,
      story: tr.story || c.story,
      steps: c.steps.map((st, i) => ({ ...st, title: tr.steps[i]?.title || st.title, text: tr.steps[i]?.text || st.text })),
      closingTitle: tr.closingTitle || c.closingTitle,
      closingText: tr.closingText || c.closingText,
      ownerRole: tr.ownerRole || c.ownerRole,
      ...(c.design && tr.design
        ? {
            design: {
              ...c.design,
              hello: tr.design.hello || c.design.hello,
              // A slot lost in translation: the page's own (translated) sentence is used instead.
              message: tr.design.message.includes("{service}") ? tr.design.message : "",
              ...(tr.design.question && tr.design.answer.includes("{answer}") ? { question: tr.design.question, answer: tr.design.answer } : { question: "", answer: "" }),
            },
          }
        : {}),
    },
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
  headline: z.string().describe("hero headline, 3-8 words: a specific promise or observation that only THIS business could make, drawn from the owner's answers or facts. Never 'service + city', never the business name"),
  sub: z.string().describe("one or two sentences under the headline, concrete: who comes here and what exactly happens / what they get, with at least one real detail (a time, a price, a place, a habit of the owner)"),
  ctaLabel: z.string().describe("main button text, 2-3 words, specific to what the customer does here (e.g. 'לאימון ניסיון', 'לקבוע טיפול')"),
  benefits: z
    .array(z.object({ icon: z.enum(SITE_ICONS), title: z.string(), text: z.string() }))
    .describe("2 to 4 reasons to choose this business, ONLY ones the information supports with a concrete fact; fewer is better than padding. Title 2-5 words, text one sentence with the fact"),
  storyTitle: z.string().describe("title of the 'about' section: a phrase from the owner's story, not 'about us' / 'נעים להכיר'"),
  story: z.string().describe("3-5 sentences, the owner's own voice (first person singular when one person runs it), built from their answers: how it started, how they work, a detail. Plain, warm, specific"),
  steps: z.array(z.object({ title: z.string(), text: z.string() })).describe("3 short steps of what actually happens, 2-4 words each (e.g. 'שולחים הודעה', 'מגיעים עם בגדי ספורט', 'אימון ראשון ב-30 ₪')"),
  closingTitle: z.string().describe("closing line, 3-8 words, an invitation in the owner's voice that refers to something specific (not 'come try us')"),
  closingText: z.string().describe("one sentence that removes the real doubt a first-timer has here, with a fact"),
  style: z
    .enum(["editorial", "bold", "warm", "minimal", "luxury", "modern", "playful", "soft", "heritage", "literary", "poster", "handmade", "tech"])
    .describe(
      'the page design that suits this business: "editorial" quiet serif (clinics, therapists, coaches); "minimal" white, clean sans (architects, designers, consultants); "luxury" refined capitals (jewellery, aesthetic clinics, boutique hotels); "literary" bookish serif (lawyers, accountants, tutors, bookshops); "heritage" sturdy traditional (family businesses, butchers, old trades); "tech" precise sans (IT, labs, repair, startups); "bold" huge condensed type (fitness, martial arts, barbers); "modern" heavy rounded sans (studios, gyms, e-commerce); "poster" loud block letters (garages, events, street food); "warm" natural and homely (B&Bs, cafés, salons); "playful" friendly round (kids, pets, sweets, party); "soft" gentle (wellness, yoga, baby, care); "handmade" hand-drawn (crafts, bakeries, florists, makers)'
    ),
  heroPrompt: z.string().describe("in English: one wide photo for the top of the page, written like a brief to a documentary photographer: a real, candid moment in this place (not posed, not glossy, no perfect models), natural available light, real textures and small imperfections, muted true-to-life colours, shot on a 35mm camera, fitting the business and its country. No text, no logos."),
  galleryPrompts: z.array(z.string()).describe("in English: 3 briefs for different documentary-style photos (the place itself, hands doing the work up close, a quiet detail or still life), candid and unposed, natural light, real textures, muted true-to-life colours. No text, no logos."),
});

/** Phrases that make a page read like every other page (Hebrew and Italian). */
const GENERIC = {
  he: ["במקום אחד", "אנרגיה טובה", "לכל מי ש", "מקצועיות", "יחס אישי", "חוויה", "הכי טוב", "באווירה", "ברמה הגבוהה", "צוות מקצועי", "בואו ל", "נעים להכיר", "שירות אדיב", "תודה שבחרתם", "המקום שלך", "לא תתאכזבו", "בדיוק בשבילך", "מגוון רחב", "פתרון מושלם"],
  it: ["a 360 gradi", "professionalità", "passione", "esperienza unica", "qualità e", "il meglio", "non te ne pentirai", "su misura per te", "ampia gamma", "soluzione perfetta", "staff qualificato", "vieni a trovarci", "chi siamo"],
};

const PAGE_RULES = (locale: string) => `How this page must read:
- Like the owner talking to a neighbour, not like marketing. Short sentences. Everyday words.
- Every sentence carries something only this business could say: a fact, a number, a habit, a place, a name, a phrase a customer said. If a sentence would fit any competitor in the same town, delete it or replace it with a specific one.
- Use the owner's answers below as the main source, and keep their wording where it is good.
- When the information is thin, write LESS (fewer benefits, a shorter story), never padding.
- Never invent facts, numbers, years, awards, reviews or quotes.
- Correct native spelling and grammar (Hebrew verb forms especially: "התחרתי", not "התחריתי"); read every sentence once more before returning.
- Never use these phrases or their spirit: ${[...new Set([...GENERIC[locale === "it" ? "it" : "he"], ...styleFor(asLocale(locale)).banned])].map((x) => `"${x}"`).join(", ")}.`;

const Critique = z.object({
  generic: z
    .array(z.object({ field: z.string(), text: z.string(), why: z.string() }))
    .describe("every line that is generic (could fit any business of this kind in this town), vague, padded or sounds like AI marketing copy; empty if none"),
});

/**
 * Writes the landing page from the business profile and, when an image model is connected,
 * draws the hero photo and three gallery photos from nothing. Photos the owner already chose stay.
 */
export async function generateSiteContent(workspaceId: string, opts: { images: boolean }) {
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const brief = getSiteContent(workspaceId).brief;
  // Design toolkit (DESIGN_TOOLKIT, default off: "" and both writer requests read exactly as before): the page's
  // anatomy from the business's real booking, address and photos, and the copy principles (Hallmark, Unslop).
  const kit = await (await import("../profession/designkit/agent")).siteKitNote(workspaceId);
  // A business that started from nothing (starter.ts) tells it in today's words ("I opened two weeks ago"), and the page
  // stays up for years. Every other page's request stays as it was.
  // It has little to tell, so the same fact tends to come back in every part of the page.
  const fresh = !!db().prepare("SELECT 1 FROM starter_kits WHERE workspace_id = ?").get(workspaceId);
  const lasting = fresh
    ? `\n- The page stays up for years, so no time that goes stale ("two weeks ago", "just opened", "a month ago"): leave it out, or give the month and year when they follow from the owner's words (today is ${new Date(now()).toISOString().slice(0, 7)}).\n- Each thing is said once on the whole page, in the part where it matters most. What the headline says does not come back in the reasons, the story, the steps or the closing, in the same words or in others; every part adds something new. When the facts run out, two reasons and a short story are a whole page.`
    : "";
  const COPY_RULES = (l: string) => (kit ? `${PAGE_RULES(l)}${lasting}\n\n${kit}` : `${PAGE_RULES(l)}${lasting}`);
  const facts = [
    `Business: ${w.name}`,
    `${w.business_description}${givenLine(workspaceId)}`,
    `Services and prices: ${p.services.map((s) => `${s.name} ${s.price} ${s.duration} ${s.notes}`.trim()).join("; ")}`,
    p.hours ? `Hours: ${p.hours}` : "",
    `Where: ${p.address || p.serviceArea}`,
    p.languages.length ? `Languages: ${p.languages.join(", ")}` : "",
    p.faq.length ? `FAQ: ${p.faq.map((f) => `${f.q} ${f.a}`).join(" | ")}` : "",
    p.neverPromise ? `Never promise: ${p.neverPromise}` : "",
    `Tone: ${p.tone} ${p.toneNotes}`,
    "",
    "The owner's own answers (the best material, use their words):",
    `How it started / who I am: ${brief.story || "(not answered)"}`,
    `What customers keep saying: ${brief.praise || "(not answered)"}`,
    `What I do differently: ${brief.different || "(not answered)"}`,
    `A detail only we have: ${brief.detail || "(not answered)"}`,
  ]
    .join("\n");
  // Photography knowledge for the hero and gallery (SHOTS_KNOWLEDGE, default off: "" and the request is unchanged).
  const shots = (await import("../profession/photography/agent")).siteShotsNote(workspaceId, () => {
    const c = getSiteContent(workspaceId);
    return { hero: !!c.heroId, gallery: c.gallery.length, images: opts.images && imageGenReady() };
  });
  const page = await writeContent({
    workspaceId,
    feature: "site",
    schema: WrittenPage,
    maxEmoji: 0,
    textOf: (x) => [x.headline, x.sub, x.ctaLabel, x.storyTitle, x.story, x.closingTitle, x.closingText, ...x.benefits.flatMap((b) => [b.title, b.text]), ...x.steps.flatMap((s) => [s.title, s.text])].join("\n"),
    system: `You are a senior copywriter who writes the websites of small independent businesses so they sound like the owner, never like a template or like AI. Write in ${languageName(locale)}, natural and native.\n\n${COPY_RULES(locale)}${shots ? `\n\n${shots}` : ""}`,
    prompt: facts,
  });
  // A second reader marks every generic line; the writer rewrites just those, with the facts at hand.
  const critique = await generateStructured({
    workspaceId,
    feature: "site:critic",
    schema: Critique,
    system: `You are a demanding editor of small-business websites. Mark every line that is generic, vague, padded, or sounds like AI marketing copy: anything that could appear on the page of another business of the same kind in the same town, any cliché, any empty adjective.${fresh ? " Mark also a line that says again what another part of the page already says: name that part, and keep the better of the two." : ""} Be strict. Language: ${languageName(locale)}.`,
    prompt: `${facts}\n\nThe page:\n${JSON.stringify({ headline: page.headline, sub: page.sub, ctaLabel: page.ctaLabel, benefits: page.benefits, storyTitle: page.storyTitle, story: page.story, steps: page.steps, closingTitle: page.closingTitle, closingText: page.closingText })}`,
  });
  if (critique.generic.length) {
    const fixed = await writeContent({
      workspaceId,
      feature: "site:rewrite",
      schema: WrittenPage,
      maxEmoji: 0,
      textOf: (x) => [x.headline, x.sub, x.story, x.closingTitle, x.closingText, ...x.benefits.flatMap((b) => [b.title, b.text])].join("\n"),
      system: `You are a senior copywriter who writes the websites of small independent businesses so they sound like the owner. Write in ${languageName(locale)}.\n\n${COPY_RULES(locale)}\n\nReturn the whole page. Rewrite ONLY the lines the editor marked (make each one specific from the facts, or remove a benefit that has no fact behind it); keep everything else exactly as it is.`,
      prompt: `${facts}\n\nDraft:\n${JSON.stringify(page)}\n\nThe editor marked:\n${critique.generic.map((g) => `- [${g.field}] "${g.text}": ${g.why}`).join("\n")}`,
    });
    Object.assign(page, fixed);
  }
  if (fresh) {
    const { keepToTold, slots } = await import("./facts");
    await keepToTold(workspaceId, "site", [...slots(page, "headline", "sub", "storyTitle", "story", "closingTitle", "closingText"), ...[...page.benefits, ...page.steps].flatMap((x) => slots(x, "title", "text"))]);
  }
  const cur = getSiteContent(workspaceId);
  // A line a little too long is shortened, never the reason a whole written page is lost (saving refuses it).
  const cut = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, ""));
  const fits = {
    ...page,
    headline: cut(page.headline, 120), sub: cut(page.sub, 300), ctaLabel: cut(page.ctaLabel, 40), storyTitle: cut(page.storyTitle, 120), story: cut(page.story, 1500),
    closingTitle: cut(page.closingTitle, 120), closingText: cut(page.closingText, 300),
    benefits: page.benefits.slice(0, 6).map((b) => ({ ...b, title: cut(b.title, 80), text: cut(b.text, 300) })),
    steps: page.steps.slice(0, 4).map((s) => ({ title: cut(s.title, 80), text: cut(s.text, 240) })),
  };
  // A design the owner chose stays; otherwise the one that fits the business.
  const next: SiteContent = { ...cur, ...fits, style: cur.style || page.style };
  // F10: every photo that could not be made is counted and recorded, never only dropped.
  const missing: string[] = [];
  if (opts.images && imageGenReady()) {
    const jobs: Promise<unknown>[] = [];
    if (!cur.heroId)
      jobs.push(
        createImageFromScratch(workspaceId, page.heroPrompt, "landscape").then(
          (m) => (next.heroId = m.id),
          (e) => missing.push(`hero (${(e as Error).message.slice(0, 100)})`)
        )
      );
    if (cur.gallery.length === 0) {
      const want = page.galleryPrompts.slice(0, 3);
      jobs.push(
        Promise.allSettled(want.map((g) => createImageFromScratch(workspaceId, g, "square"))).then((r) => {
          next.gallery = r.flatMap((x) => (x.status === "fulfilled" ? [x.value.id] : []));
          const bad = r.filter((x): x is PromiseRejectedResult => x.status === "rejected");
          if (bad.length) missing.push(`${bad.length} of ${want.length} gallery photos (${String((bad[0].reason as Error)?.message ?? bad[0].reason).slice(0, 100)})`);
        })
      );
    }
    await Promise.allSettled(jobs);
  }
  const saved = saveSiteContent(workspaceId, next);
  logActivity(workspaceId, "site", wsText(workspaceId, missing.length ? "activity.siteWrittenNoPhotos" : "activity.siteWritten"), {});
  if (missing.length) {
    console.warn("site photos:", missing.join("; "));
    const { recordAction } = await import("../actionResults");
    recordAction({ workspaceId, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "partial", reason: `site photos could not be made: ${missing.join("; ")}`, recovery: "the site text is saved; the missing photos can be made again from the site page", needsHuman: false });
  }
  if (kit) await (await import("../profession/designkit/agent")).recordPageCheck(workspaceId);
  return saved;
}
