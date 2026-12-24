/**
 * What the owner told us, and what a text says beyond it. Everything written for a business before its owner sees it
 * (the page, the Google kit, the ready posts and messages of the first-customers plan) is held against the same facts:
 * a price, an hour, a figure or a phone number nobody gave, a line about the owner's own life they never told
 * ("I live in the neighbourhood", in a post for the neighbourhood's group), and customers a new business does not have
 * yet ("who orders from me often looks for..."); both seen in a real plan, 2026-12-22. Reading is free; only a
 * text where something was found goes back, once, to an editor.
 */
import { z } from "zod";
import { db, now } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile, unpaid, type Profile } from "../../shared/profile";
import type { SiteContent } from "../../shared/site";
import { getSiteContent } from "./site";

type L = "he" | "it";
export type Beyond = { key: "price" | "time" | "number" | "otherPhone" | "owner"; what: string };
export type Told = { name: string; about: string; profile: Profile; content: SiteContent; locale: L; joined?: number; more?: string };

const digits = (s: string) => s.replace(/\D/g, "");
/** "180", "1.200", "1,200.00", "12,50" → one way of writing it. */
const sum = (s: string) => String(Number(s.replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", ".")) || 0);
const MONEY = /(?:₪|€)\s?(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s?(?:₪|€|ש"ח|ש״ח|שקל(?:ים)?|euro\b)/gi;
const sums = (s: string) => [...s.matchAll(MONEY)].map((m) => ({ text: m[0].trim(), sum: sum(m[1] ?? m[2]) }));
/** A clock time. The dot ("9.30") is Italian only, and never in a price or a date. */
const HOUR = { he: /\b([01]?\d|2[0-3]):([0-5]\d)\b/g, it: /(?<![€\d.,]\s?)\b([01]?\d|2[0-3])[:.]([0-5]\d)\b(?!\s?€|[.,]?\d|\s?euro)/gi };
const hours = (s: string, locale: L) => [...s.matchAll(HOUR[locale])].map((m) => ({ text: m[0], hour: `${Number(m[1])}:${m[2]}` }));
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;
/** Any other figure ("90 minutes", "since 1987", "over 500 dogs") with the word after it. */
const FIGURE = /(\d[\d.,]*\d)(?:\s?%|[\s-]+[\p{L}"״']+)?/gu;

/** "A month ago", "for six years": from these the writer may name the year itself (the page outlives "a month ago"). */
const AGO = { he: /לפני |מזה |מאז |השנה|החודש|השבוע|\d+ שנ(?:ים|ה)/, it: /\bfa\b|\bda (?:un|due|tre|quattro|poc|qualche|\d)|\bappena\b|\bquest[oa]? ?'?(?:anno|mese|settimana)|\bscors[oa]\b|\d+ ann[io]\b/i };
/** The years that follow from what the owner said when they joined. */
function yearsFrom(said: string, joined: number, locale: L) {
  if (!AGO[locale].test(said)) return [];
  const from = new Date(joined).getUTCFullYear(), to = new Date(now()).getUTCFullYear();
  const near = Array.from({ length: to - from + 2 }, (_, i) => from - 1 + i);
  return [...near, ...[...said.matchAll(/(\d{1,2})\s?(?:שנ(?:ים|ה)|ann[io]\b)/gi)].flatMap((m) => [from - Number(m[1]) - 1, from - Number(m[1])])];
}

/**
 * What an owner says about themselves, in the first person, and what they must have told us for it to be theirs: where
 * they live, where they come from, their family, their training, their years at it, what customers say of them.
 * ("Un abito" is a dress, "dal vivo" is live music, "אתם גרים" is about the reader: not these.)
 */
const HE = "(?<![\\u0590-\\u05ff])", END = "(?![\\u0590-\\u05ff])";
const OWNER: Record<L, [says: RegExp, told: RegExp][]> = {
  it: [
    [/(?<!\b(?:un|il|gli|tuo|suo|mio|ogni|questo|di|con)\s)(?<!['’])\babito (?:e lavoro|qui|vicino|in|a|nel|nella)\b|(?<!\bdal\s)\bvivo (?:e lavoro|qui|vicino|in|a|nel|nella)\b/i, /\babit(?:o|iamo)\b|\bviv(?:o|iamo)\b|\bcasa mia\b/i],
    [/\bsono (?:nat|cresciut)[oa]\b/i, /\bnat[oa]\b|\bcresciut[oa]\b/i],
    [/\b(?:mio (?:marito|figlio|padre|papà|nonno|zio)|mia (?:moglie|figlia|madre|mamma|nonna|zia)|i miei (?:figli|genitori|nonni))\b|\b(?:mamma|papà) di (?:un|una|due|tre)\b/i, /\b(?:mi[oa]|miei|nostr[oa]|nostri) (?:marito|moglie|figli[oa]?|padre|papà|madre|mamma|genitori|nonn[aio]|zi[aio]?)\b|\bnonn[ao]\b|\b(?:mamma|papà) di\b|\bdi famiglia\b/i],
    [/\bsono (?:diplomat|laureat|certificat|abilitat)[oa]\b/i, /\b(?:diplom|laure|certific|abilit)/i],
    [/\bda (?:sempre|generazioni)\b|\bfin da (?:bambin|piccol|ragazz)[oa]\b/i, /\bda sempre\b|\bgenerazion|\b(?:bambin|piccol|ragazz)[oa]\b|\bnonn[oai]\b/i],
    [/\bann[io] di esperienza\b|\besperienza (?:pluriennale|decennale|ventennale)\b|\bda anni\b/i, /\bann[io]\b/i],
  ],
  he: [
    [new RegExp(`${HE}(?:אני|אנחנו) (?:גם )?(?:גר|גרה|גרים|מתגורר|מתגוררת)${END}`), /(?:אני|אנחנו) (?:גם )?(?:גר|מתגורר)|בבית שלי|אצלי בבית/],
    [new RegExp(`${HE}(?:נולדתי|גדלתי)${END}`), /נולדתי|גדלתי/],
    [new RegExp(`${HE}(?:בעלי ואני|אשתי|הבעל שלי|אמא שלי|אבא שלי|סבתא שלי|סבא שלי|הילדים שלי|הבן שלי|הבת שלי)${END}|${HE}(?:אמא|אבא) ל(?:שני|שתי|שלוש|ילד)`), /בעלי ואני|אשתי|הבעל|אמא|אבא|סבתא|(?<!כפר )סבא|(?:ילדים|הבן|הבת) שלי|משפחתי/],
    [new RegExp(`${HE}(?:בוגר|בוגרת) (?:קורס|לימודי|בית|תואר|המכללה|האקדמיה)|${HE}אני (?:מוסמך|מוסמכת)${END}`), /בוגר|מוסמ|תעוד|למדתי|קורס|תואר/],
    [new RegExp(`${HE}מאז ש(?:אני|הייתי) (?:ילד|ילדה|קטן|קטנה)${END}|${HE}דור (?:שני|שלישי|רביעי)${END}|${HE}מגיל (?:צעיר|קטן)${END}`), /ילדה|ילדות|הייתי|דור |סבתא|(?<!כפר )סבא|אבא|אמא|מגיל/],
    [new RegExp(`${HE}שנ(?:ים|ות|ה)(?: של)? ניסיון${END}|${HE}ניסיון (?:של שנים|רב|עשיר)${END}|${HE}(?:מזה|כבר) שנים${END}`), /שנ(?:ים|ות|ה)|ניסיון/],
  ],
};

/** What customers do or say, as if there were some: a business that has just started has none, unless the owner told us what they say. */
const CUSTOMERS: Record<L, RegExp> = {
  it: /\b(?:i (?:miei|nostri) clienti|chi (?:ordina|compra|viene|prenota|passa) da (?:me|noi))(?: [\p{L}']+){0,2}? (?:dic(?:e|ono)|torna(?:no)?|chied(?:e|ono)|cerca(?:no)?|ama(?:no)?|consiglia(?:no)?|racconta(?:no)?|preferi(?:sce|scono))(?: spesso| sempre)?(?![\p{L}])|\bclienti (?:soddisfatti|felici|contenti|affezionati|abituali)\b|\b(?:tutti|tanti|molti) (?:mi|ci) (?:chiedono|dicono|consigliano|cercano)\b/iu,
  he: new RegExp(`${HE}ה?לקוחות (?:שלי |שלנו )?(?:כבר |תמיד )?(?:אומרים|מספרים|חוזרים|ממליצים|מבקשים|שואלים|אוהבים|מחפשים|מרוצים|קבועים|נאמנים)${END}|${HE}(?:כולם|הרבה|רבים) (?:אומרים|מספרים|מבקשים|ממליצים|שואלים) (?:לי|לנו|עלי|עליי|עלינו|אותי|אותנו)${END}`),
};

/** Everything the owner said, in the profile or in their own answers: what a text says about the business comes from there. */
const saidBy = ({ name, about, profile: p, content: c, more }: Told) =>
  [name, about, p.hours, p.address, p.serviceArea, p.neverPromise, ...p.services.flatMap((s) => [s.name, s.price, s.duration, s.notes]), ...p.faq.flatMap((f) => [f.q, f.a]), ...Object.values(c.brief), ...c.testimonials.flatMap((q) => [q.quote, q.detail]), more ?? ""].filter((x) => x.trim()).join("\n");

/** Reads a line of a text and says what in it the owner never told us. */
export function beyondTold(w: Told): (line: string) => Beyond[] {
  const { profile: p, locale } = w;
  const said = saidBy(w);
  const known = new Set(sums(said).map((x) => x.sum));
  // A price list often has the bare number.
  for (const s of p.services) for (const m of s.price.matchAll(/\d[\d.,]*/g)) known.add(sum(m[0].replace(/[.,]$/, "")));
  // What costs nothing may be written as a nought.
  if (unpaid(p) || p.services.some((s) => /gratis|gratuit|חינם|ללא (?:עלות|תשלום)|בלי תשלום/i.test(s.price))) known.add(sum("0"));
  const open = new Set(hours(said, locale).map((x) => x.hour));
  for (const m of said.matchAll(/\b([01]?\d|2[0-3])\b/g)) open.add(`${Number(m[1])}:00`);
  // "6 in the evening" and 18:00 are the same hour.
  for (const h of [...open]) if (Number(h.split(":")[0]) < 12) open.add(`${Number(h.split(":")[0]) + 12}:${h.split(":")[1]}`);
  const told = new Set([...[...said.matchAll(/\d[\d.,]*/g)].map((m) => sum(m[0].replace(/[.,]$/, ""))), ...yearsFrom(said, w.joined || now(), locale).map(String)]);
  const life = OWNER[locale].filter(([, t]) => !t.test(said)).map(([says]) => says);
  if (!w.content.brief.praise.trim() && !w.content.testimonials.length) life.push(CUSTOMERS[locale]);
  return (line) => {
    const out: Beyond[] = [];
    for (const x of sums(line)) if (!known.has(x.sum)) out.push({ key: "price", what: x.text });
    for (const x of hours(line, locale)) if (!open.has(x.hour)) out.push({ key: "time", what: x.text });
    for (const m of line.match(PHONE) ?? []) if (digits(m).length >= 9 && digits(m).slice(-8) !== digits(p.phone).slice(-8)) out.push({ key: "otherPhone", what: m.trim() });
    const rest = line.replace(MONEY, " ").replace(HOUR[locale], " ").replace(PHONE, " ");
    for (const m of rest.matchAll(FIGURE)) if (!told.has(sum(m[1]))) out.push({ key: "number", what: m[0] });
    for (const says of life) {
      const m = line.match(says);
      if (m) out.push({ key: "owner", what: m[0] });
    }
    return out;
  };
}

const Fixed = z.object({ texts: z.array(z.string()).describe("every text given, in the same order, corrected") });

/** Where ready texts are kept, so they can be put right in place: slots(plan.offer, "title", "details"). */
export type Slot = { get: () => string; set: (text: string) => void };
export const slots = <K extends string>(holder: Record<K, string>, ...keys: K[]): Slot[] => keys.map((k) => ({ get: () => holder[k], set: (text) => void (holder[k] = text) }));

/** The last resort, free and never wrong: the sentence goes, the rest stays. */
const without = (text: string, beyond: (line: string) => Beyond[]) =>
  text
    .split("\n")
    .map((line) => line.split(/(?<=[.!?…])\s+/).filter((s) => !beyond(s).length).join(" "))
    .join("\n")
    .trim();

/**
 * Ready texts that say what the owner never told us are put right in place, before anyone sees them: those texts alone
 * go back once to an editor, with what is wrong in each. What is still there after that, or when the editor can't be
 * reached, is taken out with its sentence. `more`: what else the owner said this time. Returns how many were put right.
 */
export async function keepToTold(ws: string, feature: string, texts: Slot[], more = ""): Promise<number> {
  const row = db().prepare("SELECT name, business_description, profile, created_at FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string; created_at: number };
  const locale: L = workspaceLocale(ws) === "it" ? "it" : "he";
  const w: Told = { name: row.name, about: row.business_description, profile: parseProfile(row.profile), content: getSiteContent(ws), locale, joined: row.created_at, more };
  const beyond = beyondTold(w);
  const wrong = texts.map((slot) => ({ ...slot, found: beyond(slot.get()) })).filter((x) => x.found.length);
  if (!wrong.length) return 0;
  let fixed: string[] = [];
  try {
    fixed = (
      await generateStructured({
        workspaceId: ws,
        feature: `${feature}:facts`,
        schema: Fixed,
        system: `You correct a small business's ready texts before its owner sees them, in ${languageName(locale)}. Each text says something the owner never told us; what it is stands under the text. Take exactly that out, or put in its place what the owner did tell us, so that the text still reads naturally. Every other word stays as it is, and nothing new is added.`,
        prompt: `What the owner told us:\n${saidBy(w)}\n\n${wrong.map((x, i) => `Text ${i + 1}:\n${x.get()}\nNever told: ${x.found.map((f) => `"${f.what}"`).join(", ")}`).join("\n\n")}`,
      })
    ).texts;
  } catch (e) {
    console.warn(`${feature} facts:`, (e as Error).message);
  }
  wrong.forEach((x, i) => {
    const text = fixed.length === wrong.length && fixed[i].trim() ? fixed[i].trim() : x.get();
    x.set(beyond(text).length ? without(text, beyond) : text);
  });
  return wrong.length;
}
