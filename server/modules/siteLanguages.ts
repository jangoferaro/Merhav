import crypto from "node:crypto";
import { z } from "zod";
import { db, now, logActivity } from "../db";
import { UserError } from "../errors";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { translate, type MessageKey } from "../../shared/i18n";
import { parseProfile } from "../../shared/profile";
import { SITE_LANGS, isSiteLang, type SiteLang } from "../../shared/siteLangs";
import { workspacePlan } from "../plans";
import { getSiteContent } from "./site";

/**
 * The "languages" add-on: the business page in up to N more languages (the add-on's quota), each a
 * careful translation of the page's words, the profile's services, hours and FAQ, and the page's own
 * labels. Translations follow the source by themselves: when the page or the profile changes, the
 * scheduler translates again. The team already answers customers in the language they write in.
 */

/**
 * The page's own labels (buttons, section names) that are translated with it. The list is part of what a translation is
 * made from: one word in or out, and every page there is gets translated, and paid for, again. So "site.findUs" stays,
 * though the map it stood over is gone.
 */
export const CHROME_KEYS = [
  "site.notFound", "site.book", "site.chat", "site.contact", "site.services", "site.minutes", "site.faq", "site.reviews", "site.menu", "site.aboutLabel",
  "site.words", "site.visit", "site.addressLabel", "site.phoneLabel", "site.emailLabel", "site.why", "site.how", "site.gallery", "site.contactUs", "site.call",
  "site.whatsapp", "site.hours", "site.findUs", "site.step", "site.blog", "site.readMore", "site.backToSite",
  "site.callback.title", "site.callback.hint", "site.callback.name", "site.callback.phone", "site.callback.send", "site.callback.now", "site.callback.later",
  "site.video.open", "site.video.title", "site.video.note", "site.video.close",
] as const satisfies readonly MessageKey[];
/** The labels of a page our designer laid out (content.design). Apart, so the source of every other page, and with it its translation, stays as it is. */
export const DESIGN_KEYS = [
  "site.compose.title", "site.compose.hint", "site.compose.hintMail", "site.compose.about", "site.compose.other", "site.compose.text", "site.compose.send", "site.compose.mail",
  "site.compose.hello", "site.compose.service", "site.prices", "site.offer", "site.area", "site.hoursPlain",
] as const satisfies readonly MessageKey[];

const Bundle = z.object({
  headline: z.string(),
  sub: z.string(),
  ctaLabel: z.string(),
  benefits: z.array(z.object({ title: z.string(), text: z.string() })),
  storyTitle: z.string(),
  story: z.string(),
  steps: z.array(z.object({ title: z.string(), text: z.string() })),
  closingTitle: z.string(),
  closingText: z.string(),
  ownerRole: z.string(),
  about: z.string(),
  services: z.array(z.object({ name: z.string(), price: z.string() })),
  hours: z.string(),
  serviceArea: z.string(),
  faq: z.array(z.object({ q: z.string(), a: z.string() })),
  chrome: z.array(z.object({ key: z.string(), text: z.string() })),
});
const Message = z.object({ hello: z.string(), message: z.string(), question: z.string(), answer: z.string() }).describe("the WhatsApp messages a visitor sends from the page: written as the visitor would write them");
const DesignBundle = Bundle.extend({ design: Message });
type Bundle = z.infer<typeof Bundle> & { design?: z.infer<typeof Message> };

function source(ws: string): Bundle {
  const c = getSiteContent(ws);
  const w = db().prepare("SELECT business_description, profile FROM workspaces WHERE id = ?").get(ws) as { business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const loc = workspaceLocale(ws);
  return {
    headline: c.headline,
    sub: c.sub,
    ctaLabel: c.ctaLabel,
    benefits: c.benefits.map((b) => ({ title: b.title, text: b.text })),
    storyTitle: c.storyTitle,
    story: c.story,
    steps: c.steps.map((s) => ({ title: s.title, text: s.text })),
    closingTitle: c.closingTitle,
    closingText: c.closingText,
    ownerRole: c.ownerRole,
    about: w.business_description.replace(/\[[^\]]*\]/g, "").trim(),
    services: p.services.filter((s) => s.name.trim()).map((s) => ({ name: s.name, price: s.price })),
    hours: p.hours,
    serviceArea: p.serviceArea,
    faq: p.faq.filter((f) => f.q.trim() && f.a.trim()),
    chrome: [...CHROME_KEYS, ...(c.design ? DESIGN_KEYS : [])].map((key) => ({ key, text: translate(loc, key) })),
    ...(c.design ? { design: { hello: c.design.hello, message: c.design.message, question: c.design.question, answer: c.design.answer } } : {}),
  };
}
const hashOf = (b: Bundle) => crypto.createHash("sha256").update(JSON.stringify(b)).digest("hex").slice(0, 32);

export function siteLanguages(ws: string): SiteLang[] {
  const raw = (db().prepare("SELECT site_languages FROM workspaces WHERE id = ?").get(ws) as { site_languages: string } | undefined)?.site_languages ?? "[]";
  try {
    return (JSON.parse(raw) as unknown[]).filter(isSiteLang);
  } catch {
    return [];
  }
}

/** How many languages the business may add: the add-on's quota, 0 without it. */
export function languageAllowance(ws: string) {
  const a = workspacePlan(ws).addons.languages;
  return a.active ? Math.max(a.quota, 1) : 0;
}

export function setSiteLanguages(ws: string, langs: string[]) {
  const base = workspaceLocale(ws);
  const want = [...new Set(langs.filter(isSiteLang))].filter((l) => l !== base);
  const max = languageAllowance(ws);
  if (!max && want.length) throw new UserError("addons.err.needed", undefined, 402);
  if (want.length > max) throw new UserError("siteLangs.err.tooMany", { n: max });
  db().prepare("UPDATE workspaces SET site_languages = ? WHERE id = ?").run(JSON.stringify(want), ws);
  db().prepare(`DELETE FROM site_translations WHERE workspace_id = ? AND lang NOT IN (${want.map(() => "?").join(",") || "''"})`).run(ws, ...want);
  return want;
}

/** Translates the page into one language (and stores it). */
export async function translateSiteTo(ws: string, lang: SiteLang) {
  const src = source(ws);
  const out = await generateStructured({
    workspaceId: ws,
    feature: "site-translate",
    schema: src.design ? DesignBundle : Bundle,
    system:
      `You translate a small business's web page into ${SITE_LANGS[lang].name}, as a native copywriter would write it for local customers: natural, warm and plain, never word for word, never more formal or longer than the original. ` +
      "Keep every list in the same order and length. Keep names of people, the business, streets and brands as they are (transliterate only if the script requires it). Keep prices, numbers, phone numbers and {placeholders} exactly. " +
      "In `chrome`, keep each `key` unchanged and translate only `text`. An empty string stays empty.",
    prompt: JSON.stringify(src),
  });
  const fixed: Bundle = {
    ...out,
    // The model must keep list shapes; if it didn't, the source wins for that list.
    benefits: out.benefits.length === src.benefits.length ? out.benefits : src.benefits,
    steps: out.steps.length === src.steps.length ? out.steps : src.steps,
    services: out.services.length === src.services.length ? out.services : src.services,
    faq: out.faq.length === src.faq.length ? out.faq : src.faq,
    chrome: src.chrome.map(({ key, text }) => ({ key, text: out.chrome.find((c) => c.key === key)?.text?.trim() || text })),
  };
  db()
    .prepare("INSERT INTO site_translations (workspace_id, lang, data, source_hash, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id, lang) DO UPDATE SET data = excluded.data, source_hash = excluded.source_hash, updated_at = excluded.updated_at")
    .run(ws, lang, JSON.stringify(fixed), hashOf(src), now());
  return fixed;
}

export async function translateSite(ws: string) {
  const done: SiteLang[] = [];
  for (const l of siteLanguages(ws)) {
    await translateSiteTo(ws, l);
    done.push(l);
  }
  if (done.length) logActivity(ws, "site", wsText(ws, "siteLangs.activity", { langs: done.map((l) => SITE_LANGS[l].label).join(", ") }));
  return done;
}

export function translationStatus(ws: string) {
  const h = hashOf(source(ws));
  const rows = db().prepare("SELECT lang, source_hash, updated_at FROM site_translations WHERE workspace_id = ?").all(ws) as { lang: string; source_hash: string; updated_at: number }[];
  return siteLanguages(ws).map((l) => {
    const r = rows.find((x) => x.lang === l);
    return { lang: l, label: SITE_LANGS[l].label, translatedAt: r?.updated_at ?? 0, current: !!r && r.source_hash === h };
  });
}

/** Keeps translations up to date with the page: at most once an hour per business. Runs from the scheduler. */
export async function dueTranslations(at = now()) {
  const rows = db().prepare("SELECT id FROM workspaces WHERE site_languages NOT IN ('', '[]')").all() as { id: string }[];
  let n = 0;
  for (const { id } of rows) {
    if (!languageAllowance(id)) continue;
    const h = hashOf(source(id));
    for (const l of siteLanguages(id)) {
      const r = db().prepare("SELECT source_hash, updated_at FROM site_translations WHERE workspace_id = ? AND lang = ?").get(id, l) as { source_hash: string; updated_at: number } | undefined;
      if (r && (r.source_hash === h || at - r.updated_at < 3600e3)) continue;
      await translateSiteTo(id, l).catch(() => null);
      n++;
    }
  }
  return n;
}

/** The translated parts of the public page, or null when this language isn't offered. */
export function siteTranslation(ws: string, lang: string): (Bundle & { lang: SiteLang; dir: "rtl" | "ltr" }) | null {
  if (!isSiteLang(lang) || !languageAllowance(ws) || !siteLanguages(ws).includes(lang)) return null;
  const r = db().prepare("SELECT data FROM site_translations WHERE workspace_id = ? AND lang = ?").get(ws, lang) as { data: string } | undefined;
  return r ? { ...(JSON.parse(r.data) as Bundle), lang, dir: SITE_LANGS[lang].dir } : null;
}
