import { db } from "../db";

/**
 * Entry codes and passwords (key box, door, gate, alarm, safe, Wi-Fi) never reach a customer from the team: the
 * owner sends them personally to a confirmed guest. Two nets, over everything that goes out to a customer:
 *  - hideAccessCodes(): a number next to a word such as "code" or "password";
 *  - the business's own codes, learned from what the owner wrote (documents, description, profile, agents'
 *    instructions, unit, stay and booking notes) and hidden wherever they appear, with or without such a word beside
 *    them, letters-only passwords included. Read at run time: existing businesses are covered, their data is not touched.
 *
 * What is no code has to stay readable: prices, phones, times, dates, amounts, and what the business publishes as its
 * own phone, prices, hours and address. "Accessible entrance" (כניסה נגישה) at a barber's, a plumber's "cassetta" and a
 * dance studio (ריקוד, which has קוד in it) say nothing about a code. accessPrices.test.ts holds such businesses.
 */

// \b knows only Latin letters: the edges of a word, in every alphabet.
const START = "(?<![\\p{L}\\p{N}])", END = "(?![\\p{L}\\p{N}])";
/** Hebrew writes "the", "in", "with", "and" onto the word itself. */
const JOINED = `${START}[והבלמכש]{0,3}`;

// ---- What is a number, but no code ------------------------------------------------------------------------------
const CURRENCY = `(?:₪|€|\\$|£|(?:ש["״']?ח|שקל(?:ים)?|אירו|דולר(?:ים)?|euro|eur|nis|ils|usd)${END})`;
// Every length is bounded: a customer's note can hold ten thousand digits.
const NUMBER = "(?<![\\d.,])\\d[\\d.,]{0,14}", AMOUNT = `${NUMBER}(?:\\s{0,2}[-–]\\s{0,2}\\d[\\d.,]{0,14})?`;
const UNIT = `(?:%|(?:דק['׳]|דקות|דקה|שעות|שעה|ימים|ימי|יום|לילות|לילה|שבועות|חודשים|חודש|שנים|שנה|שנות|מ["״]ר|מ'|מטר(?:ים)?|ק["״]מ|ס["״]מ|מ["״]מ|ק["״]ג|קילו|גרם|ליטר(?:ים)?|מ["״]ל|קלוריות|מגה|אחוז(?:ים)?|איש|אנשים|לקוחות|אורחים|משתתפים|סועדים|מקומות|חדרים|כיסאות|חניות|פעמים|ביקורות|המלצות|צפיות|עוקבים|פרויקטים|עבודות|יחידות|מנות|סוגים|דגמים|טיפולים|מפגשים|שיעורים|תלמידים|ילדים|סניפים|minut[oi]|min|or[ae]|giorn[oi]|nott[ei]|settiman[ae]|mes[ei]|ann[oi]|mq|m²|metr[oi]|km|cm|mm|kg|chili|grammi|litri|ml|calorie|mega|mbps|giga|person[ae]|client[ei]|ospit[ei]|post[oi]|camere|coperti|volte|recension[ei]|follower|progetti|lavori|interventi|pezzi|tipi|modelli|trattamenti|lezioni|allievi|bambini|sedi|minutes?|hours?|days?|nights?|weeks?|months?|years?|sqm|met(?:er|re)s?|people|guests?|clients?|customers?|seats?|rooms?|times|reviews?|followers?|projects?|pieces?)${END})`;
const PHONE = "(?<![\\d#*])(?:\\+|00|0|3[2-9]|1[578]00)(?:[\\s().-]{0,2}\\d){7,13}(?![\\d#*])";
const NO_CODE = new RegExp(
  [
    `(?:₪|€|\\$|£)\\s{0,3}${AMOUNT}|${AMOUNT}\\s{0,3}(?:${CURRENCY}|${UNIT})`,
    PHONE,
    "(?<!\\d)\\d{1,2}[:.]\\d{2}(?!\\d)|(?<!\\d)\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}(?!\\d)",
    // Since 1998; more than 2000; room 118; model RB60; via Roma 118.
    `${START}(?:מאז|משנת|בשנת|שנת|since|dal|nel|del|anno)\\s+(?:19|20)\\d{2}(?!\\d)`,
    `${START}(?:מעל(?:\\s+ל)?|יותר\\s+מ|כ|עד|oltre|più\\s+di|fino\\s+a|circa|over|up\\s+to|about|more\\s+than)[\\s-]{0,3}${NUMBER}`,
    `${START}(?:חדר|דירה|יחידה|בית|קומה|מספר|camera|stanza|appartamento|interno|piano|room|apt|unit|floor)\\s+\\d{1,3}(?!\\d)`,
    `${START}(?:דגם|דגמי|מק["״]ט|סדרה|סדרת|model(?:lo|li)?|serie|ral)\\s+[\\p{L}\\p{N}-]+`,
    `${START}(?:רחוב|שדרות|דרך|via|viale|corso|piazza|largo)\\s+[\\p{L}' .]{2,40}?\\s\\d{1,4}(?!\\d)`,
  ].join("|"),
  "giu"
);
/** The same text, with spaces where such numbers were: whatever is left keeps its place. */
const withoutAmounts = (s: string) => s.replace(NO_CODE, (m) => " ".repeat(m.length));

// ---- The words ---------------------------------------------------------------------------------------------------
/** Words that announce a code. Not a dress code, a discount code, a tax code or a post code. */
const CODE_WORD =
  `(?:${JOINED}(?:קוד(?:י|ים|ן|נית)?${END}(?!\\s+(?:ה|ל|ב)?(?:קופון|הנח|הטב|מבצע|הזמנ|לבוש|אתי|מוצר|פריט|צבע|פתוח|מקור|QR))|סיסמ\\p{L}{0,3}${END})` +
  `|${START}(?<!(?:dress|promo|discount|coupon|qr|zip|postal|bar|colou?r|source)[\\s-])(?:codic[ei]|codes?|pin|password|passcode)${END}(?!\\s+(?:di\\s+|a\\s+)?(?:sconto|promo\\p{L}*|coupon|fiscale|postale|prenotazione|destinatario|univoco|sdi|ateco|articolo|prodotto|colore|etico|civile|della\\s+strada|barre|qr)))`;
/** Boxes that open with a code: where one is spoken of, the number near it is that code. */
const KEY_BOX = `(?:(?:תיבת|קופסת|כספת)[\\s-]*ה?מפתחות|keybox|key\\s*box|lock\\s*box|key\\s*safe|cassett(?:a|ina)\\s+(?:(?:delle|porta|di\\s+sicurezza)\\s*)*chiavi)${END}`;
const STRONG = new RegExp(`${CODE_WORD}|${KEY_BOX}`, "giu");
/** Ways in. Every trade has them (an entrance, a door to repair, keys to copy), so alone they prove nothing. */
const WAY_IN = new RegExp(`(?:כספת|אזעק|אינטרקום|דלת|מנעול)|${JOINED}(?:שער|כניסה|כניסת|וויי?[\\s-]*פיי?|וויפי)${END}|${START}(?:cassett(?:a|ina)|combinazione|serratura|cancello|citofono|allarme|wi-?fi|wlan|ssid|chiav[ei]|portone|porta|gate|door|alarm|safe)${END}`, "iu");
/** Right before the number: "opens with", "press", "alarm:". */
const OPENS = new RegExp(`(?:נפתח|לפתוח|תפתחו|פתחו|הקיש|תקיש|הקלד|הקליד|תקליד|לחצ|היכנס|תיכנס|נכנסים|apre|aprire|apri|digit|prem[iu]|inseri|entra|opens?|press|enter|type|dial|unlock)[^\\d#*]{0,20}[#*]?$|(?:אזעק\\p{L}*|שער|דלת|כניסה|allarme|cancello|portone|porta|serratura|combinazione|gate|door|alarm|safe)[^\\d:=\\n]{0,16}[:=–-]\\s*[#*]?$|combinazione\\s*$`, "iu");

// "password: sunflower", "סיסמת הוויפיי - sunflower", "Wi-Fi: CasaMare2024", "codice: ALFA": the value, letters or digits.
const PASSWORD = new RegExp(`(?:${JOINED}סיסמ\\p{L}{0,3}${END}|${START}(?:password|passcode|pwd|wi-?fi|wlan)${END})[^:=\\n]{0,20}?\\s*[:=–-]\\s*([!-~]{4,40})`, "giu");
const CODE_IN_CAPITALS = /(?<![\p{L}\p{N}-])(?:[Cc]odice|[Cc]ode|PIN|[Pp]in)\s*[:=]\s*([A-Z0-9]{4,20})(?![\p{L}\p{N}])/gu;
/** What stands after "Wi-Fi:" or "password:" and is an ordinary word. */
const ORDINARY = /^(?:gratis|gratuit[oaie]|free|inclus[oaie]|included|disponibil[ei]|available|veloc[ei]|fast|chied\p{L}*|richied\p{L}*|fornit[oa]|consegnat[oa]|inviat[oa]|scritt[oa]|espost[oa]|verrà|sarà|riceverai|alla|nella|sulla|presso|reception|ask|will|given|sent|upon|request|with|from|your|https?:.*)$/iu;

// ---- Learning the business's own codes ----------------------------------------------------------------------------
// A value with a digit in it, e.g. 4721, A47#2, 12-34.
const TOKEN = /[\p{L}\p{N}#*]+(?:-[\p{L}\p{N}#*]+)*/gu;

function looksLikeCode(t: string, near: boolean): boolean {
  const digits = t.replace(/\D/g, "").length;
  if (!digits || t.length < 3 || digits > 9 || /^\d{1,2}$/.test(t)) return false;
  // "h24", "RC3": letters with a digit, far from any word for a code.
  return near || !/\p{L}/u.test(t) || (t.length > 3 && digits > 1);
}

type Learned = { sure: Set<string>; maybe: Set<string>; open: Set<string> };

/** Whoever lets rooms writes "the main door, 4590" where others write what a door costs. */
const CHECK_IN = /צ['׳]?ק[\s-]*אין|check[\s-]?in/iu;

/**
 * `shown`: the text is one the business shows (its profile, its description). There only a number close to a word for
 * a code, or right after "opens with", is taken for one. In the owner's own notes, and wherever guests check in, every
 * number on a line that speaks of a way in is.
 */
function fromText(text: string, out: Learned, shown: boolean) {
  const open = shown && !CHECK_IN.test(text);
  const learn = (to: Set<string>, value: string) => {
    to.add(value);
    const bare = value.replace(/[#*]/g, "");
    if (bare !== value && bare.length > 2) to.add(bare);
  };
  for (const line of text.split(/\n|(?<=[.!?])\s+/)) {
    const said = [...line.matchAll(STRONG)].map((m) => [m.index, m.index + m[0].length]), wayIn = WAY_IN.test(line);
    const close = (at: number, end: number) => said.some(([a, b]) => (at >= b ? at - b <= 60 : a - end <= 30));
    // "9 3 1 8": said slowly, and learned as 9318 too.
    if (said.length)
      for (const m of line.matchAll(/(?<!\d)\d(?:[ -]\d){2,7}(?!\d)/g))
        if (close(m.index, m.index + m[0].length)) {
          out.sure.add(m[0]);
          out.sure.add(m[0].replace(/\D/g, ""));
        }
    if (said.length || wayIn)
      for (const m of withoutAmounts(line).matchAll(TOKEN)) {
        // "ה-4721": the code without the letter written onto it.
        const joined = /^[והבלמכש]{1,3}-?(?=[\d#*])/u.exec(m[0])?.[0].length ?? 0, t = m[0].slice(joined), at = m.index + joined;
        const near = close(at, at + t.length);
        if (!looksLikeCode(t, near)) continue;
        if (said.length && (near || !open)) learn(out.sure, t);
        else if (wayIn && (!open || /[#*]/.test(t) || OPENS.test(line.slice(0, at)))) learn(out.maybe, t);
      }
    for (const m of line.matchAll(PASSWORD)) {
      const v = m[1].replace(/^["'(]+|["').,;!?]+$/g, "");
      if (v.length > 3 && !ORDINARY.test(v)) out.sure.add(v);
    }
    for (const m of line.matchAll(CODE_IN_CAPITALS)) out.sure.add(m[1]);
  }
}

/** What the business publishes of itself: numbers in these fields are its own, unless a code is spoken of beside them. */
const PUBLISHED = new Set(["phone", "email", "website", "price", "duration", "hours", "address", "serviceArea", "bookingLink", "reviewLink", "paymentLink"]);
function fromProfile(raw: string, out: Learned, shown: boolean) {
  let profile: unknown;
  try {
    profile = JSON.parse(raw || "{}");
  } catch {
    return fromText(raw, out, shown);
  }
  const walk = (v: unknown, key: string) => {
    if (typeof v === "string") {
      const here: Learned = { sure: new Set(), maybe: new Set(), open: new Set() };
      fromText(v, here, shown);
      for (const t of here.sure) out.sure.add(t);
      for (const t of here.maybe) out.maybe.add(t);
      if (PUBLISHED.has(key)) for (const n of v.match(/\d{3,}/g) ?? []) if (!here.sure.has(n) && !here.maybe.has(n)) out.open.add(n);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(profile, "");
}

function columns(table: string): Set<string> {
  try {
    return new Set((db().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  } catch {
    return new Set();
  }
}

const SOURCES: [table: string, column: string][] = [
  ["docs", "content"],
  ["workspaces", "business_description"],
  ["workspaces", "profile"],
  ["agents", "instructions"],
  ["lodging_units", "notes"],
  ["stays", "notes"],
  ["bookings", "notes"],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
type Known = { at: number; secrets: string[]; sure: Set<string>; find: RegExp | null };
const cache = new Map<string, Known>();
const TTL = 30_000;

function known(workspaceId: string): Known {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const found: Learned = { sure: new Set(), maybe: new Set(), open: new Set() };
  const lets = columns("lodging_units").has("workspace_id") && !!db().prepare("SELECT 1 FROM lodging_units WHERE workspace_id = ? LIMIT 1").get(workspaceId);
  for (const [table, column] of SOURCES) {
    const cols = columns(table), key = table === "workspaces" ? "id" : "workspace_id";
    if (!cols.has(column) || !cols.has(key)) continue;
    const rows = db().prepare(`SELECT ${column} AS t FROM ${table} WHERE ${key} = ?`).all(workspaceId) as { t: string | null }[];
    for (const r of rows)
      if (r.t) {
        if (column === "profile") fromProfile(String(r.t), found, !lets);
        else fromText(String(r.t), found, table === "workspaces" && !lets);
      }
  }
  // Longest first, so a longer value is hidden whole.
  const secrets = [...new Set([...found.sure, ...found.maybe])].filter((s) => !found.open.has(s)).sort((a, b) => b.length - a.length);
  const now: Known = {
    at: Date.now(),
    secrets,
    sure: new Set([...found.sure].map((s) => s.toLowerCase())),
    // Whole values only: 4721 is hidden, 47210 is not.
    find: secrets.length ? new RegExp(`${START}(?:${secrets.map(esc).join("|")})${END}`, "giu") : null,
  };
  cache.set(workspaceId, now);
  return now;
}

/** The business's entry codes and passwords, as the owner wrote them. */
export const accessSecrets = (workspaceId: string): string[] => known(workspaceId).secrets;

/** For tests and after the owner edits the business's data. */
export function forgetAccessSecrets(workspaceId?: string) {
  if (workspaceId) cache.delete(workspaceId);
  else cache.clear();
}

// ---- Hiding ------------------------------------------------------------------------------------------------------
const AFTER_WORD = new RegExp(`(${CODE_WORD}[^\\d\\n]{0,24}?)(\\d[\\d\\s#*-]{2,11}\\d|\\d{3,})`, "giu");
const PRICED = new RegExp(`^\\s*(?:${CURRENCY}|${UNIT})`, "iu");
const CALL = /התקשר|חייג|טלפון|טל['׳.]|נייד|וואטסאפ|whatsapp|chiam|telefon|\btel\b|cell|call|phone|mobile/iu;

/** A number after a word for a code is hidden, and only the number. "Your code: call 052-1234567" and "the code is good for 120 minutes" stay. */
export function hideAccessCodes(text: string): string {
  return text.replace(AFTER_WORD, (m: string, lead: string, n: string, at: number) => {
    if (/[₪€$£]\s*$/.test(lead) || PRICED.test(text.slice(at + m.length))) return m;
    if (CALL.test(lead) && n.replace(/\D/g, "").length > 8) return m;
    return `${lead}[***]`;
  });
}

/** Whether the text carries one of the business's codes, or a code after a keyword. */
export function hasAccessSecret(workspaceId: string, text: string): boolean {
  return hideAccessSecrets(workspaceId, text) !== text;
}

/** The text a customer may see: the business's codes hidden wherever they appear, plus any code after a keyword. */
export function hideAccessSecrets(workspaceId: string, text: string): string {
  if (!text) return text;
  const { find, sure } = known(workspaceId);
  if (!find) return hideAccessCodes(text);
  const left = withoutAmounts(text), phones = [...text.matchAll(new RegExp(PHONE, "gu"))].map((m) => [m.index, m.index + m[0].length]);
  const out = text.replace(find, (m: string, at: number) => {
    // Part of a phone number; or a number we are not sure of, which stands here as a price or an amount.
    if (phones.some(([a, b]) => at >= a && at + m.length <= b)) return m;
    return !sure.has(m.toLowerCase()) && !left.slice(at, at + m.length).trim() ? m : "[***]";
  });
  return hideAccessCodes(out);
}

/** The same over every string inside a JSON-shaped value (a public page, a turn's messages). */
export function hideAccessSecretsDeep<T>(workspaceId: string, value: T): T {
  if (typeof value === "string") return hideAccessSecrets(workspaceId, value) as T;
  if (Array.isArray(value)) return value.map((v) => hideAccessSecretsDeep(workspaceId, v)) as T;
  if (value && typeof value === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) o[k] = hideAccessSecretsDeep(workspaceId, v);
    return o as T;
  }
  return value;
}
