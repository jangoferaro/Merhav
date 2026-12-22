/**
 * The delivery check: before a page our designer laid out goes online, it is opened and tried like a customer would
 * (siteBrowser.ts), and its words are held against what the owner told us. The team's quality person signs it (Ben;
 * Elisa in Italy) and can be asked to run it again. What it finds has a level:
 *   stop: customers could not reach the business, or would reach someone else. The page does not go online.
 *   fix:  worth correcting first. The owner may still say "publish anyway".
 *   note: good to know.
 * Only pages with content.design are held at the gate. Every page made before it goes on and off exactly as it did,
 * and a page that is already online is never taken down by a check.
 */
import crypto from "node:crypto";
import { z } from "zod";
import type { Request } from "express";
import { db, logActivity, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { resolveAuth } from "../auth";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { isStandInName } from "../../shared/businessName";
import { languageName } from "../../shared/locale";
import { normalizePhone } from "../../shared/phone";
import { parseProfile, type Profile } from "../../shared/profile";
import type { SiteContent } from "../../shared/site";
import { saveProfile } from "./profile";
import { getSiteContent, getSiteSettings, publicSite, saveSiteSettings, workspaceBySite } from "./site";
import { inspectPage, type BrowserReport, type Fault } from "./siteBrowser";

export type Level = "stop" | "fix" | "note";
type TextKey = "noContact" | "noWhatsapp" | "noName" | "notWritten" | "leftover" | "price" | "time" | "number" | "otherPhone" | "stale" | "language" | "noHours" | "noPlace" | "noBrowser" | "eye";
export type Found = { key: TextKey | Fault["key"]; level: Level; what: string; at?: "phone" | "desktop" };
/** `look`: what our own eyes said about a page that was just made (secondLook), and how it was laid out until then. Kept for us, not shown. */
export type SiteReport = { found: Found[]; controls: number; messages: number; pages: number; browser: boolean; ms: number; look?: z.infer<typeof Look> & { was: string } };
type Row = { status: "running" | "done"; hash: string; report: string; publish: number; updated_at: number };

/** What the owner can put right themselves; anything else in a report is ours to put right. */
export const OWNERS: ReadonlySet<Found["key"]> = new Set<Found["key"]>(["noContact", "noWhatsapp", "noName", "notWritten", "leftover", "price", "time", "number", "otherPhone", "stale", "language", "noHours", "noPlace"]);

// ---- The words against the facts --------------------------------------------

const digits = (s: string) => s.replace(/\D/g, "");
/** "180", "1.200", "1,200.00", "12,50" → one way of writing it. */
const sum = (s: string) => String(Number(s.replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", ".")) || 0);
const MONEY = /(?:₪|€)\s?(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s?(?:₪|€|ש"ח|ש״ח|שקל(?:ים)?|euro\b)/gi;
const sums = (s: string) => [...s.matchAll(MONEY)].map((m) => ({ text: m[0].trim(), sum: sum(m[1] ?? m[2]) }));
/** A clock time. The dot ("9.30") is Italian only, and never in a price or a date. */
const HOUR = { he: /\b([01]?\d|2[0-3]):([0-5]\d)\b/g, it: /(?<![€\d.,]\s?)\b([01]?\d|2[0-3])[:.]([0-5]\d)\b(?!\s?€|[.,]?\d|\s?euro)/gi };
const hours = (s: string, locale: "he" | "it") => [...s.matchAll(HOUR[locale])].map((m) => ({ text: m[0], hour: `${Number(m[1])}:${m[2]}` }));
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;
/** Any other figure ("90 minutes", "since 1987", "over 500 dogs") with the word after it. */
const FIGURE = /(\d[\d.,]*\d)(?:\s?%|[\s-]+[\p{L}"״']+)?/gu;
/** How much of a text is written in the page's language (Italian against English: by the small words of each). */
function inOwn(text: string, locale: "he" | "it") {
  if (locale === "it") {
    const count = (re: RegExp) => (text.match(re) ?? []).length;
    return count(/\b(?:the|and|with|your|you|for|our|we)\b/gi) <= count(/\b(?:di|e|il|la|le|per|che|con|un|una|del|della|si|non|a|i)\b/gi);
  }
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length < 40 || letters.filter((x) => /[\u0590-\u05ff]/.test(x)).length / letters.length > 0.6;
}
/** Words about time that were true the week the page was written. */
const STALE = {
  he: /לפני (?:יומיים|שבועיים|שבוע|חודשיים|חודש|כמה (?:ימים|שבועות|חודשים))|רק (?:עכשיו|לאחרונה) פתח\S*|(?:השבוע|החודש) פתח\S*|אתמול/,
  it: /\b(?:una|due|tre|poche|qualche) settiman[ae] fa\b|\b(?:un|due|tre|pochi|qualche) (?:mes[ei]|giorn[oi]) fa\b|\b(?:la settimana|il mese) scors[ao]\b|\b(?:appena|da poco) aperto\b|\bieri\b/i,
};

/** "A month ago", "for six years": from these the writer may name the year itself (the page outlives "a month ago"). */
const AGO = { he: /לפני |מזה |מאז |השנה|החודש|השבוע|\d+ שנ(?:ים|ה)/, it: /\bfa\b|\bda (?:un|due|tre|quattro|poc|qualche|\d)|\bappena\b|\bquest[oa]? ?'?(?:anno|mese|settimana)|\bscors[oa]\b|\d+ ann[io]\b/i };
/** The years that follow from what the owner said when they joined. */
function yearsFrom(said: string, joined: number, locale: "he" | "it") {
  if (!AGO[locale].test(said)) return [];
  const from = new Date(joined).getUTCFullYear(), to = new Date(now()).getUTCFullYear();
  const near = Array.from({ length: to - from + 2 }, (_, i) => from - 1 + i);
  return [...near, ...[...said.matchAll(/(\d{1,2})\s?(?:שנ(?:ים|ה)|ann[io]\b)/gi)].flatMap((m) => [from - Number(m[1]) - 1, from - Number(m[1])])];
}

/** Every line of the page with words of its own. */
function linesOf(c: SiteContent) {
  const d = c.design;
  return [c.headline, c.sub, c.ctaLabel, ...c.benefits.flatMap((b) => [b.title, b.text]), c.storyTitle, c.story, ...c.steps.flatMap((s) => [s.title, s.text]), c.closingTitle, c.closingText, ...(d ? [d.hello, d.message.replace("{service}", ""), d.question, d.answer.replace("{answer}", "")] : [])]
    .map((x) => x.trim())
    .filter(Boolean);
}

/** What can be known without opening the page. Free and immediate. */
export function checkWords(w: { name: string; about: string; profile: Profile; content: SiteContent; locale: "he" | "it"; book: boolean; joined?: number }): Found[] {
  const { profile: p, content: c, locale } = w;
  const out: Found[] = [];
  const add = (key: Found["key"], level: Level, what = "") => out.push({ key, level, what: what.slice(0, 120) });
  if (!p.phone.trim() && !p.email.trim() && !w.book) add("noContact", "stop");
  else if (!/^\+(9725\d{8}|393\d{8,9})$/.test(normalizePhone(p.phone, locale))) add("noWhatsapp", "note");
  if (isStandInName(w.name)) add("noName", "stop", w.name);
  const lines = linesOf(c);
  if (!c.headline.trim()) add("notWritten", "stop");
  // Everything the owner said, in the profile or in their own answers: a figure on the page has to come from there.
  const said = [w.about, p.hours, p.address, p.serviceArea, p.neverPromise, ...p.services.flatMap((s) => [s.name, s.price, s.duration, s.notes]), ...p.faq.flatMap((f) => [f.q, f.a]), ...Object.values(c.brief), ...c.testimonials.flatMap((q) => [q.quote, q.detail])].join("\n");
  const known = new Set(sums(said).map((x) => x.sum));
  // A price list often has the bare number.
  for (const s of p.services) for (const m of s.price.matchAll(/\d[\d.,]*/g)) known.add(sum(m[0].replace(/[.,]$/, "")));
  const open = new Set(hours(said, locale).map((x) => x.hour));
  for (const m of said.matchAll(/\b([01]?\d|2[0-3])\b/g)) open.add(`${Number(m[1])}:00`);
  // "6 in the evening" and 18:00 are the same hour.
  for (const h of [...open]) if (Number(h.split(":")[0]) < 12) open.add(`${Number(h.split(":")[0]) + 12}:${h.split(":")[1]}`);
  const told = new Set([...[...said.matchAll(/\d[\d.,]*/g)].map((m) => sum(m[0].replace(/[.,]$/, ""))), ...yearsFrom(said, w.joined || now(), locale).map(String)]);
  for (const line of lines) {
    const left = line.match(/\[[^\]]{2,}\]|\{[a-z]+\}|\bundefined\b|\bNaN\b|lorem ipsum/i);
    if (left) add("leftover", "stop", left[0]);
    for (const x of sums(line)) if (!known.has(x.sum)) add("price", "fix", x.text);
    for (const x of hours(line, locale)) if (!open.has(x.hour)) add("time", "fix", x.text);
    for (const m of line.match(PHONE) ?? []) if (digits(m).length >= 9 && digits(m).slice(-8) !== digits(p.phone).slice(-8)) add("otherPhone", "fix", m.trim());
    const rest = line.replace(MONEY, " ").replace(HOUR[locale], " ").replace(PHONE, " ");
    for (const m of rest.matchAll(FIGURE)) if (!told.has(sum(m[1]))) add("number", "fix", m[0]);
    const old = line.match(STALE[locale]);
    if (old) add("stale", "fix", old[0]);
  }
  if (!inOwn(lines.join(" "), locale)) add("language", "fix");
  if (!p.hours.trim()) add("noHours", "note");
  if (!p.address.trim() && !p.serviceArea.trim()) add("noPlace", "note");
  return out.filter((f, i) => out.findIndex((g) => g.key === f.key && g.what === f.what) === i);
}

/** A fault on the page itself: a way in that is lost, or leads to someone else, stops it. The rest is worth correcting. */
const levelOf = (f: Fault): Level => (["notOpen", "wrongContact", "message"].includes(f.key) || (f.wayIn && ["dead", "covered", "unnamed", "badLink"].includes(f.key)) ? "stop" : f.key === "firstScreen" ? "note" : "fix");

// ---- The check of one business's page ---------------------------------------

const facts = (ws: string) => {
  const w = db().prepare("SELECT name, business_description, profile, created_at FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string; created_at: number };
  return { name: w.name, about: w.business_description, joined: w.created_at, profile: parseProfile(w.profile), content: getSiteContent(ws), locale: (workspaceLocale(ws) === "it" ? "it" : "he") as "he" | "it" };
};
export const isDesigned = (ws: string) => !!getSiteContent(ws).design;

/** The page as it is now, in one short code: a check is about one version of the page, and says nothing about the next. */
export function pageHash(ws: string) {
  const { privacy: _p, video: _v, callback: _c, ...page } = publicSite(ws);
  return crypto.createHash("sha256").update(JSON.stringify({ v: 1, page })).digest("hex").slice(0, 32);
}

// A draft is shown to the check, and to nobody else outside the business: a pass only this process knows, for as long
// as the check runs.
const passes = new Map<string, string>();
/** The draft this request may see: the business's own people (signed in), or our check. */
export function draftFor(req: Request, slug: string): { ws: string; own: boolean } | null {
  const row = db().prepare("SELECT id FROM workspaces WHERE site_slug = ? AND site_enabled = 0").get(slug.toLowerCase()) as { id: string } | undefined;
  if (!row) return null;
  if (passes.get(String(req.headers["x-site-check"] ?? "")) === row.id) return { ws: row.id, own: false };
  const auth = resolveAuth(req);
  return auth?.user && auth.workspaceId === row.id ? { ws: row.id, own: true } : null;
}
/** The page this request may see: a live one to everyone, a draft as above. */
export function visiblePage(req: Request, slug: string) {
  const live = workspaceBySite(slug);
  return live ? { ws: live, own: false, draft: false } : ((d) => (d ? { ...d, draft: true } : null))(draftFor(req, slug));
}

/** A long page as one picture a reader can read: cut into screens, side by side. */
async function sheet(s: BrowserReport["shots"][number]) {
  const sharp = (await import("sharp")).default;
  const phone = s.at === "phone";
  const [w, h, cols, most] = phone ? [390, 1100, 4, 4] : [768, 600, 2, 6];
  const page = await sharp(s.jpeg).resize({ width: w }).toBuffer({ resolveWithObject: true });
  const n = Math.min(most, Math.ceil(page.info.height / h));
  const cuts = await Promise.all(
    Array.from({ length: n }, async (_, i) => ({
      input: await sharp(page.data).extract({ left: 0, top: i * h, width: w, height: Math.min(h, page.info.height - i * h) }).toBuffer(),
      left: (i % cols) * (w + 12),
      top: Math.floor(i / cols) * (h + 12),
    }))
  );
  const wide = Math.min(n, cols) * (w + 12) - 12, high = Math.ceil(n / cols) * (h + 12) - 12;
  return sharp({ create: { width: wide, height: high, channels: 3, background: "#808080" } }).composite(cuts).jpeg({ quality: 80 }).toBuffer();
}

let browse = inspectPage;
/** Tests give the browser part its answer. */
export const setInspector = (f: typeof inspectPage) => void (browse = f);

async function runCheck(ws: string, shots = false): Promise<{ report: SiteReport; shots: BrowserReport["shots"] }> {
  const at = now();
  const f = facts(ws);
  const site = publicSite(ws);
  const found = checkWords({ ...f, book: !!(site.bookingPath || site.externalBooking || site.contactFormPath) });
  const pass = crypto.randomBytes(24).toString("hex");
  passes.set(pass, ws);
  let seen: BrowserReport | null = null;
  try {
    seen = await browse(`http://127.0.0.1:${ENV.port}/p/${getSiteSettings(ws).slug}`, { phone: f.profile.phone, email: f.profile.email, locale: f.locale, headers: { "x-site-check": pass } }, { shots });
    for (const x of seen.faults) found.push({ key: x.key, level: levelOf(x), what: x.what, at: x.at });
    if (seen.outside.some((u) => !/^https:\/\/(wa\.me|www\.google\.com\/maps)/.test(u))) console.warn("[site-check] the page calls outside:", ws, [...new Set(seen.outside.map((u) => new URL(u).host))].join(" "));
  } catch (e) {
    console.error("[site-check] browser:", ws, (e as Error).message);
    found.push({ key: "noBrowser", level: "fix", what: "" });
  } finally {
    passes.delete(pass);
  }
  // Ours to put right, and the owner cannot: it has to reach us.
  for (const x of found) if (!OWNERS.has(x.key) && x.key !== "noBrowser" && x.level !== "note") console.error("[site-check] fault of ours:", ws, x.key, x.at ?? "", x.what);
  const order: Level[] = ["stop", "fix", "note"];
  found.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { report: { found, controls: seen?.controls ?? 0, messages: seen?.messages ?? 0, pages: seen?.pages ?? 0, browser: !!seen, ms: now() - at }, shots: seen?.shots ?? [] };
}

/** Pages being written and laid out right now (siteDesign.ts): there is nothing to check until they are done. */
export const making = new Map<string, Promise<SiteContent>>();
const row = (ws: string) => db().prepare("SELECT status, hash, report, publish, updated_at FROM site_checks WHERE workspace_id = ?").get(ws) as Row | undefined;
const jobs = new Map<string, Promise<void>>();
/** Pages just made that nobody has looked at yet. */
const unseen = new Set<string>();
export const checkDone = (ws: string) => jobs.get(ws) ?? Promise.resolve();
const worst = (r: SiteReport): "stop" | "fix" | "ok" => (r.found.some((f) => f.level === "stop") ? "stop" : r.found.some((f) => f.level === "fix") ? "fix" : "ok");

export type CheckView = { status: "none" | "making" | "running" | "done"; result: "stop" | "fix" | "ok" | null; current: boolean; report: SiteReport | null; publishing: boolean; by: string; at: number };
export function checkView(ws: string): CheckView {
  if (making.has(ws) && !jobs.has(ws)) return { status: "making", result: null, current: false, report: null, publishing: false, by: signer(ws), at: 0 };
  const r = row(ws);
  const running = r?.status === "running" && jobs.has(ws);
  const report = r?.report ? (JSON.parse(r.report) as SiteReport) : null;
  return { status: running ? "running" : report ? "done" : "none", result: report ? worst(report) : null, current: !!r && r.hash === pageHash(ws), report, publishing: running && !!r?.publish, by: signer(ws), at: r?.updated_at ?? 0 };
}
/** Who signs: the quality person of this business's team, by the name they have there. */
const signer = (ws: string) => ((db().prepare("SELECT name FROM agents WHERE workspace_id = ? AND catalog_key = 'quality'").get(ws) as { name: string } | undefined)?.name ?? "").split(" · ")[0];

/**
 * Checks the page in the background; a check already running is joined. `publish`: the owner asked for the page to be
 * online, so when nothing stands in the way it goes online as soon as the check ends. `first`: the page has just been
 * made, so somebody also looks at it (one paid look), and it is laid out again once if it does not stand up.
 */
export function startCheck(ws: string, opts: { publish?: boolean; anyway?: boolean; first?: boolean } = {}) {
  if (opts.publish) db().prepare("UPDATE site_checks SET publish = ? WHERE workspace_id = ?").run(opts.anyway ? 2 : 1, ws);
  if (opts.first) unseen.add(ws);
  if (jobs.has(ws)) return jobs.get(ws)!;
  db()
    .prepare("INSERT INTO site_checks (workspace_id, status, hash, report, publish, updated_at) VALUES (?,'running','','',?,?) ON CONFLICT(workspace_id) DO UPDATE SET status = 'running', publish = excluded.publish, updated_at = excluded.updated_at")
    .run(ws, opts.publish ? (opts.anyway ? 2 : 1) : 0, now());
  const before = checkView(ws).result;
  const job = (async () => {
    await making.get(ws)?.catch(() => {});
    // The page may be edited while it is being checked: then what was seen is no longer the page, and it is checked again.
    for (let round = 0; round < 3; round++) {
      let hash = pageHash(ws);
      let { report, shots } = await runCheck(ws, unseen.delete(ws));
      if (shots.length && (await secondLook(ws, report, shots))) {
        hash = pageHash(ws);
        const { look } = report;
        report = { ...(await runCheck(ws)).report, look };
      }
      db().prepare("UPDATE site_checks SET status = 'done', hash = ?, report = ?, updated_at = ? WHERE workspace_id = ?").run(hash, JSON.stringify(report), now(), ws);
      if (hash === pageHash(ws) && !unseen.has(ws)) break;
    }
    const r = row(ws)!;
    const w = worst(JSON.parse(r.report) as SiteReport);
    if (r.publish && r.hash === pageHash(ws) && (w === "ok" || (w === "fix" && r.publish === 2))) saveSiteSettings(ws, { enabled: true });
    db().prepare("UPDATE site_checks SET publish = 0 WHERE workspace_id = ?").run(ws);
    // News only: a page that still works after an edit is not a line in the owner's day.
    if (w !== before) logActivity(ws, "site", wsText(ws, w === "ok" ? "inspect.activity.ok" : "inspect.activity.found", { name: signer(ws) || wsText(ws, "inspect.title") }), {});
  })()
    .catch((e) => {
      console.error("[site-check]", ws, (e as Error).message);
      db().prepare("UPDATE site_checks SET status = 'done', publish = 0 WHERE workspace_id = ?").run(ws);
    })
    .finally(() => jobs.delete(ws));
  jobs.set(ws, job);
  return job;
}

/**
 * The one way a page goes online: from My Site, from the chat with the team, and with an own domain. A page our
 * designer laid out goes through the check first, unless this very version already passed it.
 */
export function publishSite(ws: string, opts: { anyway?: boolean } = {}): { live: boolean; done: Promise<void> } {
  if (getSiteSettings(ws).enabled) return { live: true, done: Promise.resolve() };
  const v = isDesigned(ws) ? checkView(ws) : null;
  const known = v?.status === "done" && v.current;
  if (!v || (known && (v.result === "ok" || (v.result === "fix" && opts.anyway)))) {
    saveSiteSettings(ws, { enabled: true });
    return { live: true, done: Promise.resolve() };
  }
  // This very version was tried and something was found: it waits for the owner, there is nothing to look for again.
  if (known && v.report!.browser) return { live: false, done: Promise.resolve() };
  return { live: false, done: startCheck(ws, { publish: true, anyway: opts.anyway }) };
}

/** Looks again when the page is no longer the one that was checked, or a restart cut the check off. Asked by the screen that shows it. */
export function freshCheck(ws: string) {
  if (!isDesigned(ws) || making.has(ws)) return;
  const v = checkView(ws);
  const r = row(ws);
  const cut = r?.status === "running" && !jobs.has(ws);
  // The browser did not open last time: worth another try, but not at every glance at the screen.
  const blind = v.report && !v.report.browser && now() - v.at > 60e3;
  if (v.status === "running" || (v.status === "done" && v.current && !cut && !blind)) return;
  void startCheck(ws, { publish: !!r?.publish, anyway: r?.publish === 2 });
}

/** After a restart: a check that was cut off is made again, so a page its owner asked to put online still gets there. */
export function resumeChecks() {
  const cut = db().prepare("SELECT workspace_id AS ws FROM site_checks WHERE status = 'running'").all() as { ws: string }[];
  for (const { ws } of cut) freshCheck(ws);
  return cut.length;
}

/** The number customers write to, given right where its absence stopped the page. Not the owner's private line unless they say so. */
export function setContact(ws: string, phone: string) {
  const locale = workspaceLocale(ws);
  const e164 = normalizePhone(phone, locale);
  if (!/^\+\d{9,15}$/.test(e164)) throw new UserError("errand.err.phone");
  const w = facts(ws);
  saveProfile(ws, w.about, { ...w.profile, phone: e164 });
}

// ---- A pair of eyes ----------------------------------------------------------

const Look = z.object({
  broken: z.array(z.string()).describe("what a visitor would take for a mistake in what you SEE (words over words, a cut word, an empty area that looks like something is missing, letters hard to read), each in one short sentence that says where; empty when nothing is wrong"),
  own: z.boolean().describe("true when the page clearly belongs to this business; false when, with the name changed, it could stand for any other business of any kind"),
  change: z.string().describe("usually empty. Only five things about the page can be chosen again: how it is built (a big sign, bands of days, a coloured column, a letter), which colour fills its opening, whether its corners are square or round, what comes right after the opening, and the band drawn across it. Write here only when one of THESE is wrong for this business or is itself the cause of something broken: which one, and why, in one sentence. The size of letters, the spacing and the words cannot be chosen again: those belong in broken"),
});

/** One paid look at the finished page by someone who did not design it. It never stops a page. True: the page did not stand up and was laid out again. */
async function secondLook(ws: string, report: SiteReport, shots: BrowserReport["shots"]): Promise<boolean> {
  const f = facts(ws);
  let seen: z.infer<typeof Look>;
  try {
    seen = await generateStructured({
      workspaceId: ws,
      feature: "site:look",
      schema: Look,
      maxTokens: 2500,
      images: await Promise.all(shots.map(async (s) => ({ mime: "image/jpeg" as const, data: (await sheet(s)).toString("base64") }))),
      system: `You check a small business's web page before it is handed to its owner. You did not make it. You see it as a visitor does: first on a phone, then on a computer. Each picture is one page cut into screens, in reading order from the left, row by row; a cut between two screens is ours, not the page's, and what follows the visitor down the page appears once, at the top. Judge only what is in the pictures. Do not comment on the words' meaning, on missing photos, or on taste. Write in ${languageName(workspaceLocale(ws))}.`,
      prompt: `The business: ${f.name}. ${f.about}`,
    });
  } catch (e) {
    console.warn("site look:", (e as Error).message);
    return false;
  }
  const d = f.content.design;
  report.look = { ...seen, was: d ? [d.layout, d.field, d.shape, d.next, d.band].join(" ") : "" };
  // What nobody can choose is ours to fix in the page itself: kept with the report and in the log, not laid out again.
  if (seen.broken.length) console.warn(`site look (${ws}):`, seen.broken.join(" | ").slice(0, 600));
  if (!seen.change.trim()) return false;
  // Laid out again with what was seen; the page that results is checked like any other.
  try {
    const { designSite } = await import("./siteDesign");
    await designSite(ws, seen.change.trim().slice(0, 600));
    return true;
  } catch (e) {
    console.warn("site redesign:", (e as Error).message);
    for (const what of seen.broken.slice(0, 4)) report.found.push({ key: "eye", level: "note", what: what.replace(/\s+/g, " ").trim().slice(0, 200) });
    return false;
  }
}

// ---- For the people of the team ----------------------------------------------

/** The report as the team's person tells it: in the business's language, one line each. */
export function reportText(ws: string, v = checkView(ws)) {
  if (!v.report) return wsText(ws, "inspect.none");
  const line = (f: Found) => `- ${wsText(ws, `inspect.${f.key}`, { what: f.what })}${f.at ? ` (${wsText(ws, `inspect.at.${f.at}`)})` : ""}`;
  const part = (level: Level) => v.report!.found.filter((f) => f.level === level).map(line);
  return [
    v.report.browser ? wsText(ws, "inspect.did", { n: v.report.controls, m: v.report.messages }) : "",
    ...(["stop", "fix", "note"] as const).flatMap((l) => (part(l).length ? [`${wsText(ws, `inspect.level.${l}`)}:`, ...part(l)] : [])),
    v.result === "ok" ? wsText(ws, "inspect.ok") : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The quality person's own tool: opens the page and tries it, on request. Reads only; publishing stays the owner's. */
export function inspectTools(ws: string) {
  return [
    {
      name: "check_business_page",
      description: "Open the business's web page in a real browser, as a phone and as a computer, press every button and link, compare every price, hour and number with the business profile, and get the list of what was found. Takes up to a minute. It changes nothing and publishes nothing.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        await startCheck(ws);
        const s = getSiteSettings(ws);
        return `${reportText(ws)}\n(${s.enabled ? `The page is online: ${ENV.publicUrl ?? ""}/p/${s.slug}` : "The page is a draft; only the owner puts it online."})`;
      },
    },
  ];
}
